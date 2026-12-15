const content = document.querySelector("#content");
const tabs = document.querySelector("#tabs");
const notice = document.querySelector("#notice");
const roleSelect = document.querySelector("#active-role");
const signOutButton = document.querySelector("#sign-out");
const authReady = Boolean(
  window.supabase?.createClient &&
    window.SUPABASE_CONFIG?.url &&
    window.SUPABASE_CONFIG?.publishableKey,
);
const supabase = authReady
  ? window.supabase.createClient(
      window.SUPABASE_CONFIG.url,
      window.SUPABASE_CONFIG.publishableKey,
    )
  : null;

const roleNames = {
  md: "Managing Director",
  coo: "Chief Operating Officer",
  regional_manager: "Regional Manager",
  branch_manager: "Branch Manager",
  storekeeper: "Storekeeper",
  sales_officer: "Sales Officer",
  route_sales: "Route Sales",
  truck_sales: "Truck Sales",
  accountant: "Accountant",
};
const movementNames = {
  receipt: "Receipt",
  sale: "Sale",
  issue: "Issue to stockist",
  transfer: "Transfer out",
};

let currentUser;
let profile;
let roles = [];
let currentTab = "Dashboard";
let posts = [];
let products = [];

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text !== undefined && text !== null) element.textContent = String(text);
  if (className) element.className = className;
  return element;
}

function setNotice(text, isError = false) {
  notice.textContent = text;
  notice.className = isError ? "error" : "";
}

function formatNumber(value) {
  return Number(value || 0).toLocaleString("en-US");
}

function isAdmin() {
  return profile?.is_active && ["md", "coo"].includes(profile.active_role);
}

function hasRole(...names) {
  return names.includes(profile?.active_role);
}

async function requireData(query) {
  const { data, error } = await query;
  if (error) throw error;
  return data;
}

function makeTable(headers, rows) {
  const wrapper = node("div", undefined, "table-wrap");
  const table = node("table");
  const head = node("thead");
  const headerRow = node("tr");
  headers.forEach((value) => headerRow.append(node("th", value)));
  head.append(headerRow);
  const body = node("tbody");
  if (!rows.length) {
    const row = node("tr");
    const cell = node("td", "No records available.");
    cell.colSpan = headers.length;
    row.append(cell);
    body.append(row);
  } else {
    rows.forEach((values) => {
      const row = node("tr");
      values.forEach((value) => row.append(node("td", value ?? "—")));
      body.append(row);
    });
  }
  table.append(head, body);
  wrapper.append(table);
  return wrapper;
}

function addPanel(parent, title, description) {
  const panel = node("section", undefined, "panel");
  panel.append(node("h2", title));
  if (description) panel.append(node("p", description, "muted"));
  parent.append(panel);
  return panel;
}

function addField(parent, labelText, name, inputType = "text") {
  const wrapper = node("div");
  const id = `field-${name}`;
  const label = node("label", labelText);
  label.htmlFor = id;
  const input = node("input");
  input.id = id;
  input.name = name;
  input.type = inputType;
  wrapper.append(label, input);
  parent.append(wrapper);
  return input;
}

function addSelect(parent, labelText, name, options) {
  const wrapper = node("div");
  const id = `field-${name}`;
  const label = node("label", labelText);
  label.htmlFor = id;
  const select = node("select");
  select.id = id;
  select.name = name;
  options.forEach(([value, text]) => {
    const option = node("option", text);
    option.value = value;
    select.append(option);
  });
  wrapper.append(label, select);
  parent.append(wrapper);
  return select;
}

async function refreshProfile() {
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  if (!sessionData.session) {
    window.location.replace("./");
    return false;
  }
  currentUser = sessionData.session.user;
  profile = await requireData(
    supabase.from("user_profiles")
      .select("user_id,email,full_name,active_role,jurisdiction,post_id,is_active")
      .eq("user_id", currentUser.id)
      .single(),
  );
  roles = await requireData(
    supabase.from("user_roles")
      .select("role,jurisdiction,post_id")
      .eq("user_id", currentUser.id),
  );
  if (!profile.is_active || !profile.active_role || roles.length === 0) {
    roleSelect.disabled = true;
    content.replaceChildren(
      node("h1", "Access not assigned"),
      node("p", "Your account is awaiting authorization. Contact an administrator."),
    );
    return false;
  }
  roleSelect.replaceChildren();
  roles.forEach((assignment) => {
    const option = node("option", roleNames[assignment.role] || assignment.role);
    option.value = assignment.role;
    option.selected = assignment.role === profile.active_role;
    roleSelect.append(option);
  });
  roleSelect.disabled = roles.length < 2;
  return true;
}

function availableTabs() {
  const result = ["Dashboard", "Reports"];
  if (hasRole("storekeeper", "sales_officer", "route_sales", "truck_sales", "branch_manager")) {
    result.splice(1, 0, "Record");
  }
  if (isAdmin()) result.push("Access and audit");
  return result;
}

function renderTabs() {
  tabs.replaceChildren();
  const available = availableTabs();
  if (!available.includes(currentTab)) currentTab = "Dashboard";
  available.forEach((name) => {
    const button = node("button", name);
    button.type = "button";
    button.setAttribute("aria-current", name === currentTab ? "page" : "false");
    button.addEventListener("click", () => {
      currentTab = name;
      render();
    });
    tabs.append(button);
  });
}

async function loadLookups() {
  posts = await requireData(
    supabase.from("posts").select("id,name,jurisdiction").order("name"),
  );
  products = await requireData(
    supabase.from("products").select("size,refill_price").eq("active", true).order("size"),
  );
}

async function loadSalesReport(fromDate, toDate) {
  if (hasRole("md", "coo", "regional_manager", "accountant")) {
    return await requireData(
      supabase.rpc("get_sales_report", {
        p_from: fromDate || null,
        p_to: toDate || null,
      }),
    );
  }
  const query = supabase.from("v_sales_daily")
    .select("post_id,movement_date,units,revenue")
    .order("movement_date", { ascending: false });
  if (fromDate) query.gte("movement_date", fromDate);
  if (toDate) query.lte("movement_date", toDate);
  return await requireData(query);
}

async function renderDashboard() {
  const root = node("div");
  root.append(node("h1", "Operations dashboard"));
  root.append(node(
    "p",
    `${roleNames[profile.active_role]}${profile.post_id ? ` · ${posts.find((post) => post.id === profile.post_id)?.name || profile.post_id}` : profile.jurisdiction ? ` · ${profile.jurisdiction}` : " · all posts"}`,
    "muted",
  ));

  if (hasRole("regional_manager", "accountant")) {
    const rows = await loadSalesReport();
    const totalUnits = rows.reduce((sum, item) => sum + Number(item.units), 0);
    const revenue = rows.reduce((sum, item) => sum + Number(item.revenue), 0);
    const grid = node("div", undefined, "grid");
    [[formatNumber(totalUnits), "Cylinders sold"], [formatNumber(revenue), "Sales (TZS)"]]
      .forEach(([value, label]) => {
        const card = node("div", undefined, "card");
        card.append(node("strong", value), node("span", label, "muted"));
        grid.append(card);
      });
    root.append(grid);
    root.append(makeTable(
      ["Date", "Post", "Product", "Units", "Revenue (TZS)"],
      rows.map((row) => [
        row.movement_date,
        row.post_name || posts.find((post) => post.id === row.post_id)?.name || row.post_id,
        row.product || "All products",
        formatNumber(row.units),
        formatNumber(row.revenue),
      ]),
    ));
  } else {
    const sales = await loadSalesReport();
    const units = sales.reduce((sum, item) => sum + Number(item.units), 0);
    const revenue = sales.reduce((sum, item) => sum + Number(item.revenue), 0);
    const grid = node("div", undefined, "grid");
    [[formatNumber(units), "Cylinders sold"], [formatNumber(revenue), "Sales (TZS)"]]
      .forEach(([value, label]) => {
        const card = node("div", undefined, "card");
        card.append(node("strong", value), node("span", label, "muted"));
        grid.append(card);
      });
    root.append(grid);

    if (isAdmin() || hasRole("branch_manager", "storekeeper")) {
      const stock = await requireData(
        supabase.from("v_stock")
          .select("post_name,product,book_quantity")
          .order("post_name")
          .order("product"),
      );
      root.append(
        node("h2", "Book stock"),
        makeTable(
          ["Post", "Cylinder", "On hand"],
          stock.map((row) => [row.post_name, row.product, formatNumber(row.book_quantity)]),
        ),
      );
    }
  }

  if (isAdmin()) {
    const margin = await requireData(
      supabase.from("v_margin_daily")
        .select("post_id,movement_date,gross_margin")
        .order("movement_date", { ascending: false }),
    );
    root.append(
      node("h2", "Gross margin (TZS)"),
      makeTable(
        ["Date", "Post", "Gross margin"],
        margin.map((row) => [
          row.movement_date,
          posts.find((post) => post.id === row.post_id)?.name || row.post_id,
          formatNumber(row.gross_margin),
        ]),
      ),
    );
  }

  if (hasRole("branch_manager", "storekeeper") || isAdmin()) {
    const reconciliation = await requireData(
      supabase.from("v_reconciliation")
        .select("post_name,product,book_quantity,physical_quantity,difference,value_at_cost")
        .order("post_name")
        .order("product"),
    );
    root.append(
      node("h2", "Book vs physical count"),
      makeTable(
        ["Post", "Cylinder", "Book", "Physical", "Difference", "Value at cost (TZS)"],
        reconciliation.map((row) => [
          row.post_name,
          row.product,
          formatNumber(row.book_quantity),
          row.physical_quantity === null ? "Not counted" : formatNumber(row.physical_quantity),
          row.difference === null ? "—" : formatNumber(row.difference),
          isAdmin() && row.value_at_cost !== null ? formatNumber(row.value_at_cost) : "Restricted",
        ]),
      ),
    );
  }
  content.replaceChildren(root);
}

async function renderReports() {
  const root = node("div");
  root.append(node("h1", "Sales reports"));
  const panel = addPanel(root, "Filter reports", "Select an optional date range.");
  const fields = node("div", undefined, "form-row");
  const from = addField(fields, "From", "from", "date");
  const to = addField(fields, "To", "to", "date");
  panel.append(fields);
  const output = node("div");
  const run = node("button", "Run report", "button");
  run.type = "button";
  panel.append(run);
  root.append(output);
  run.addEventListener("click", async () => {
    run.disabled = true;
    try {
      const rows = await loadSalesReport(from.value, to.value);
      output.replaceChildren(makeTable(
        ["Date", "Post", "Product", "Units", "Revenue (TZS)"],
        rows.map((row) => [
          row.movement_date,
          row.post_name || posts.find((post) => post.id === row.post_id)?.name || row.post_id,
          row.product || "All products",
          formatNumber(row.units),
          formatNumber(row.revenue),
        ]),
      ));
      setNotice("");
    } catch (error) {
      setNotice(error.message || "Could not load the report.", true);
    } finally {
      run.disabled = false;
    }
  });
  run.click();
  content.replaceChildren(root);
}

async function renderRecord() {
  const root = node("div");
  root.append(node("h1", "Record operations"));
  const operationalRole = profile.active_role;
  const canMove = ["storekeeper", "sales_officer", "route_sales", "truck_sales"]
    .includes(operationalRole);
  if (canMove) {
    const panel = addPanel(root, "Record a stock movement", "Movements are permanent ledger entries. Use a corrective entry instead of editing a saved movement.");
    const form = node("form");
    const fields = node("div", undefined, "form-row");
    const types = operationalRole === "storekeeper"
      ? ["receipt", "issue", "transfer"]
      : ["sale"];
    const type = addSelect(fields, "Movement", "movement_type", types.map((value) => [value, movementNames[value]]));
    const post = addSelect(fields, "Post", "post_id", posts.map((item) => [item.id, item.name]));
    const product = addSelect(fields, "Cylinder size", "product", products.map((item) => [item.size, item.size]));
    const quantity = addField(fields, "Quantity", "quantity", "number");
    quantity.min = "1";
    quantity.step = "1";
    const date = addField(fields, "Date", "movement_date", "date");
    date.value = new Date().toISOString().slice(0, 10);
    form.append(fields);
    let party;
    if (operationalRole === "storekeeper") {
      party = addField(form, "Stockist or receiving store", "party");
    }
    form.append(node("p", "Sales channel is assigned from your role.", "muted"));
    const save = node("button", "Save movement", "button");
    save.type = "submit";
    form.append(save);
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      save.disabled = true;
      try {
        const amount = Number(quantity.value);
        if (!Number.isInteger(amount) || amount <= 0) {
          throw new Error("Quantity must be a positive whole number.");
        }
        if (party && types.find((value) => value === type.value) && type.value !== "receipt" && !party.value.trim()) {
          throw new Error("Name the recipient for issues and transfers.");
        }
        const channel = operationalRole === "route_sales"
          ? "route"
          : operationalRole === "truck_sales"
          ? "truck"
          : "depot";
        const { error } = await supabase.from("movements").insert({
          post_id: post.value,
          product: product.value,
          movement_type: type.value,
          quantity: amount,
          party: party?.value.trim() || null,
          movement_date: date.value,
          channel,
        });
        if (error) throw error;
        form.reset();
        date.value = new Date().toISOString().slice(0, 10);
        setNotice("Movement recorded.");
      } catch (error) {
        setNotice(error.message || "Could not save the movement.", true);
      } finally {
        save.disabled = false;
      }
    });
    panel.append(form);
  }

  if (["branch_manager", "storekeeper"].includes(operationalRole)) {
    const panel = addPanel(root, "Record physical stock count", "Counts are append-only and preserve the count history.");
    const form = node("form");
    const fields = node("div", undefined, "form-row");
    const post = addSelect(fields, "Post", "count_post", posts.map((item) => [item.id, item.name]));
    const product = addSelect(fields, "Cylinder size", "count_product", products.map((item) => [item.size, item.size]));
    const quantity = addField(fields, "Physical quantity", "count_quantity", "number");
    quantity.min = "0";
    quantity.step = "1";
    const date = addField(fields, "Count date", "count_date", "date");
    date.value = new Date().toISOString().slice(0, 10);
    form.append(fields);
    const save = node("button", "Save count", "button");
    save.type = "submit";
    form.append(save);
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      save.disabled = true;
      try {
        const amount = Number(quantity.value);
        if (!Number.isInteger(amount) || amount < 0) {
          throw new Error("Physical quantity must be a non-negative whole number.");
        }
        const { error } = await supabase.from("stock_counts").insert({
          post_id: post.value,
          product: product.value,
          quantity: amount,
          count_date: date.value,
        });
        if (error) throw error;
        form.reset();
        date.value = new Date().toISOString().slice(0, 10);
        setNotice("Physical count recorded.");
      } catch (error) {
        setNotice(error.message || "Could not save the count.", true);
      } finally {
        save.disabled = false;
      }
    });
    panel.append(form);
  }

  if (!canMove && !["branch_manager", "storekeeper"].includes(operationalRole)) {
    root.append(node("p", "Your active role has view-only access to the operations ledger."));
  }
  content.replaceChildren(root);
}

async function callUserAction(payload) {
  const { data, error } = await supabase.functions.invoke("manage-users", { body: payload });
  if (error) throw error;
  if (data?.error) throw new Error(data.error);
  return data;
}

function addUserActionButton(parent, text, action, email, danger = false) {
  const button = node("button", text, `button${danger ? " danger" : " secondary"}`);
  button.type = "button";
  button.addEventListener("click", async () => {
    if (action === "delete_user" && !window.confirm(`Permanently delete ${email}?`)) return;
    button.disabled = true;
    try {
      const result = await callUserAction({ action, email });
      setNotice(result.message || "User action completed.");
      await renderAccess();
    } catch (error) {
      setNotice(error.message || "User action failed.", true);
    } finally {
      button.disabled = false;
    }
  });
  parent.append(button);
}

async function renderAccess() {
  const root = node("div");
  root.append(node("h1", "Access and audit"));

  const invitePanel = addPanel(root, "Invite or assign a role", "One account can hold more than one role. Each user selects only roles assigned to them.");
  const form = node("form");
  const fields = node("div", undefined, "form-row");
  const email = addField(fields, "Email address", "user_email", "email");
  email.required = true;
  const roleOptions = Object.keys(roleNames).map((role) => [role, roleNames[role]]);
  const role = addSelect(fields, "Role", "user_role", roleOptions);
  const jurisdiction = addSelect(
    fields,
    "Jurisdiction (regional manager)",
    "jurisdiction",
    [["", "Choose jurisdiction"], ...[...new Set(posts.map((post) => post.jurisdiction))].map((value) => [value, value])],
  );
  const postId = addSelect(
    fields,
    "Post (operational role)",
    "post_id",
    [["", "Choose post"], ...posts.map((post) => [post.id, post.name])],
  );
  form.append(fields);
  const actions = node("div", undefined, "form-actions");
  const invite = node("button", "Invite user", "button");
  invite.type = "submit";
  const assign = node("button", "Assign role to existing user", "button secondary");
  assign.type = "button";
  actions.append(invite, assign);
  form.append(actions);
  invitePanel.append(form);

  const submitRoleAction = async (action) => {
    const body = {
      action,
      email: email.value.trim(),
      role: role.value,
      jurisdiction: role.value === "regional_manager" ? jurisdiction.value : undefined,
      postId: ["branch_manager", "storekeeper", "sales_officer", "route_sales", "truck_sales"].includes(role.value)
        ? postId.value
        : undefined,
    };
    if (!body.email) throw new Error("Enter an email address.");
    await callUserAction(body);
  };
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    invite.disabled = true;
    assign.disabled = true;
    try {
      await submitRoleAction("invite");
      form.reset();
      setNotice("Invitation sent.");
      await renderAccess();
    } catch (error) {
      setNotice(error.message || "Could not invite user.", true);
    } finally {
      invite.disabled = false;
      assign.disabled = false;
    }
  });
  assign.addEventListener("click", async () => {
    invite.disabled = true;
    assign.disabled = true;
    try {
      await submitRoleAction("set_role");
      setNotice("Role assigned.");
      await renderAccess();
    } catch (error) {
      setNotice(error.message || "Could not assign role.", true);
    } finally {
      invite.disabled = false;
      assign.disabled = false;
    }
  });

  const users = await requireData(
    supabase.from("user_profiles")
      .select("user_id,email,full_name,active_role,is_active")
      .order("email"),
  );
  const assignments = await requireData(
    supabase.from("user_roles").select("user_id,role,jurisdiction,post_id"),
  );
  const assignmentText = (userId) => assignments
    .filter((assignment) => assignment.user_id === userId)
    .map((assignment) => {
      const scope = assignment.jurisdiction || (assignment.post_id && posts.find((post) => post.id === assignment.post_id)?.name);
      return `${roleNames[assignment.role] || assignment.role}${scope ? ` (${scope})` : ""}`;
    })
    .join(", ") || "No roles";
  const table = node("div", undefined, "table-wrap");
  const grid = node("table");
  const head = node("tr");
  ["User", "Roles", "Status", "Actions"].forEach((name) => head.append(node("th", name)));
  const thead = node("thead");
  thead.append(head);
  const tbody = node("tbody");
  users.forEach((user) => {
    const row = node("tr");
    row.append(node("td", `${user.full_name || ""}${user.full_name ? " · " : ""}${user.email || user.user_id}`));
    row.append(node("td", assignmentText(user.user_id)));
    row.append(node("td", user.is_active ? `Active · ${roleNames[user.active_role] || user.active_role}` : "Revoked"));
    const actionCell = node("td");
    const buttons = node("div", undefined, "form-actions");
    if (user.is_active) {
      addUserActionButton(buttons, "Revoke access", "revoke_access", user.email, true);
    } else {
      addUserActionButton(buttons, "Restore access", "restore_access", user.email);
    }
    addUserActionButton(buttons, "Send reset email", "reset_password", user.email);
    addUserActionButton(buttons, "Delete", "delete_user", user.email, true);
    actionCell.append(buttons);
    row.append(actionCell);
    tbody.append(row);
  });
  grid.append(thead, tbody);
  table.append(grid);
  root.append(node("h2", "User accounts"), table);

  const audit = await requireData(
    supabase.from("audit_log")
      .select("occurred_at,user_id,table_name,action,row_data")
      .order("occurred_at", { ascending: false })
      .limit(50),
  );
  root.append(
    node("h2", "Recent audit trail"),
    makeTable(
      ["Time", "User ID", "Table", "Action", "Details"],
      audit.map((entry) => [
        new Date(entry.occurred_at).toLocaleString(),
        entry.user_id,
        entry.table_name,
        entry.action,
        JSON.stringify(entry.row_data),
      ]),
    ),
  );
  content.replaceChildren(root);
}

async function render() {
  if (!profile?.is_active || !profile.active_role) return;
  renderTabs();
  setNotice("");
  content.replaceChildren(node("p", "Loading…"));
  try {
    if (currentTab === "Record") await renderRecord();
    else if (currentTab === "Reports") await renderReports();
    else if (currentTab === "Access and audit" && isAdmin()) await renderAccess();
    else await renderDashboard();
  } catch (error) {
    content.replaceChildren(node("p", error.message || "Could not load operations data.", "error"));
    setNotice("Could not load the requested data.", true);
  }
}

roleSelect.addEventListener("change", async () => {
  roleSelect.disabled = true;
  try {
    const { error } = await supabase.rpc("switch_role", {
      target_role: roleSelect.value,
    });
    if (error) throw error;
    if (await refreshProfile()) {
      currentTab = "Dashboard";
      await loadLookups();
      await render();
    }
  } catch (error) {
    setNotice(error.message || "Could not switch roles.", true);
  } finally {
    roleSelect.disabled = roles.length < 2;
  }
});

signOutButton.addEventListener("click", async () => {
  signOutButton.disabled = true;
  const { error } = await supabase.auth.signOut();
  if (error) {
    signOutButton.disabled = false;
    setNotice(error.message || "Could not sign out.", true);
    return;
  }
  window.location.replace("./");
});

async function start() {
  if (!authReady) {
    content.replaceChildren(node("p", "Sign-in is unavailable. Reload the page and try again.", "error"));
    return;
  }
  try {
    const permitted = await refreshProfile();
    if (!permitted) return;
    await loadLookups();
    await render();
  } catch (error) {
    content.replaceChildren(node("p", error.message || "Could not load your account.", "error"));
  }
}

if (authReady) {
  supabase.auth.onAuthStateChange((event) => {
    if (event === "SIGNED_OUT") window.location.replace("./");
  });
}
start();
