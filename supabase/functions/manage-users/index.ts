import { createClient } from "npm:@supabase/supabase-js@2";

type ManagedRole =
  | "md"
  | "coo"
  | "regional_manager"
  | "branch_manager"
  | "storekeeper"
  | "sales_officer"
  | "route_sales"
  | "truck_sales"
  | "accountant";

type RequestBody = {
  action: string;
  email?: string;
  role?: ManagedRole;
  jurisdiction?: string;
  postId?: string;
};

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const supabaseUrl = Deno.env.get("SUPABASE_URL");
const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const siteUrl = Deno.env.get("SITE_URL");
const allowedOrigin = Deno.env.get("ALLOWED_ORIGIN");

function response(body: Record<string, unknown>, status = 200): Response {
  const headers = new Headers({
    "Content-Type": "application/json",
    "Vary": "Origin",
  });
  if (allowedOrigin) {
    headers.set("Access-Control-Allow-Origin", allowedOrigin);
    headers.set(
      "Access-Control-Allow-Headers",
      "authorization, apikey, content-type, x-client-info",
    );
    headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
  }
  return new Response(JSON.stringify(body), { status, headers });
}

function normalizedEmail(email: unknown): string {
  if (typeof email !== "string") {
    throw new HttpError(400, "A valid email address is required.");
  }
  const normalized = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    throw new HttpError(400, "A valid email address is required.");
  }
  return normalized;
}

function parseRole(role: unknown): ManagedRole {
  const valid: ManagedRole[] = [
    "md",
    "coo",
    "regional_manager",
    "branch_manager",
    "storekeeper",
    "sales_officer",
    "route_sales",
    "truck_sales",
    "accountant",
  ];
  if (typeof role !== "string" || !valid.includes(role as ManagedRole)) {
    throw new HttpError(400, "Choose a valid user role.");
  }
  return role as ManagedRole;
}

function resetUrl(): string {
  const base = siteUrl!.endsWith("/") ? siteUrl! : `${siteUrl!}/`;
  return new URL("reset-password.html", base).href;
}

async function auditAdminAction(
  admin: ReturnType<typeof createClient>,
  actorId: string,
  action: string,
  rowData: Record<string, unknown>,
): Promise<void> {
  const { error } = await admin.from("audit_log").insert({
    user_id: actorId,
    table_name: "admin_action",
    action,
    row_data: rowData,
  });
  if (error) {
    throw new HttpError(500, `The action completed, but its audit record failed: ${error.message}`);
  }
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return response({});
  if (request.method !== "POST") {
    return response({ error: "Method not allowed." }, 405);
  }

  const origin = request.headers.get("Origin");
  if (origin && allowedOrigin && origin !== allowedOrigin) {
    return response({ error: "Origin is not allowed." }, 403);
  }
  if (!supabaseUrl || !anonKey || !serviceRoleKey || !siteUrl || !allowedOrigin) {
    return response({ error: "The function is missing required configuration." }, 500);
  }

  try {
    const authorization = request.headers.get("Authorization");
    if (!authorization?.startsWith("Bearer ")) {
      throw new HttpError(401, "A signed-in administrator is required.");
    }

    const callerClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authorization } },
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data: callerData, error: callerError } = await callerClient.auth.getUser();
    if (callerError || !callerData.user) {
      throw new HttpError(401, "Your session is invalid or expired.");
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data: profile, error: profileError } = await admin
      .from("user_profiles")
      .select("active_role, is_active")
      .eq("user_id", callerData.user.id)
      .maybeSingle();
    if (profileError || !profile?.is_active || !["md", "coo"].includes(profile.active_role)) {
      throw new HttpError(403, "Only active MD or COO users can manage accounts.");
    }
    const { data: adminRole, error: roleError } = await admin
      .from("user_roles")
      .select("role")
      .eq("user_id", callerData.user.id)
      .eq("role", profile.active_role)
      .maybeSingle();
    if (roleError || !adminRole) {
      throw new HttpError(403, "An active MD or COO role assignment is required.");
    }

    let parsedBody: unknown;
    try {
      parsedBody = await request.json();
    } catch {
      throw new HttpError(400, "A valid JSON request body is required.");
    }
    if (!parsedBody || typeof parsedBody !== "object" || Array.isArray(parsedBody)) {
      throw new HttpError(400, "A valid JSON request body is required.");
    }
    const body = parsedBody as RequestBody;
    if (typeof body.action !== "string") {
      throw new HttpError(400, "An action is required.");
    }

    if (body.action === "invite" || body.action === "set_role") {
      const email = normalizedEmail(body.email);
      const role = parseRole(body.role);
      let jurisdiction: string | null = null;
      let postId: string | null = null;

      if (role === "regional_manager") {
        if (typeof body.jurisdiction !== "string" || !body.jurisdiction.trim()) {
          throw new HttpError(400, "A jurisdiction is required for regional managers.");
        }
        const { data: post, error } = await admin
          .from("posts")
          .select("jurisdiction")
          .eq("jurisdiction", body.jurisdiction.trim())
          .limit(1)
          .maybeSingle();
        if (error || !post) {
          throw new HttpError(400, "The selected jurisdiction does not exist.");
        }
        jurisdiction = post.jurisdiction;
      } else if (
        ["branch_manager", "storekeeper", "sales_officer", "route_sales", "truck_sales"]
          .includes(role)
      ) {
        if (typeof body.postId !== "string" || !body.postId.trim()) {
          throw new HttpError(400, "A post is required for this role.");
        }
        const { data: post, error } = await admin
          .from("posts")
          .select("id")
          .eq("id", body.postId.trim())
          .maybeSingle();
        if (error || !post) {
          throw new HttpError(400, "The selected post does not exist.");
        }
        postId = post.id;
      }

      let targetUserId: string;
      if (body.action === "invite") {
        const { data, error } = await admin.auth.admin.inviteUserByEmail(email, {
          redirectTo: siteUrl,
        });
        if (error || !data.user) {
          throw new HttpError(400, error?.message ?? "The invitation could not be created.");
        }
        targetUserId = data.user.id;
      } else {
        const { data: target, error } = await admin
          .from("user_profiles")
          .select("user_id")
          .eq("email", email)
          .maybeSingle();
        if (error || !target) {
          throw new HttpError(404, "No user account was found for that email.");
        }
        targetUserId = target.user_id;
      }

      const { error: assignmentError } = await admin
        .from("user_roles")
        .upsert(
          {
            user_id: targetUserId,
            role,
            jurisdiction,
            post_id: postId,
          },
          { onConflict: "user_id,role" },
        );
      if (assignmentError) {
        if (body.action === "invite") {
          const { error: cleanupError } = await admin.auth.admin.deleteUser(targetUserId);
          const cleanup = cleanupError
            ? " The invited user could not be removed; contact an administrator."
            : "";
          throw new HttpError(500, `The role could not be assigned.${cleanup}`);
        }
        throw new HttpError(400, assignmentError.message);
      }

      const { data: current, error: currentError } = await admin
        .from("user_profiles")
        .select("active_role")
        .eq("user_id", targetUserId)
        .maybeSingle();
      if (currentError || !current) {
        throw new HttpError(500, "The user profile could not be found.");
      }
      if (!current.active_role) {
        const { error: updateError } = await admin
          .from("user_profiles")
          .update({
            active_role: role,
            jurisdiction,
            post_id: postId,
            is_active: true,
          })
          .eq("user_id", targetUserId);
        if (updateError) {
          throw new HttpError(500, updateError.message);
        }
      } else if (body.action === "invite") {
        const { error: activateError } = await admin
          .from("user_profiles")
          .update({ is_active: true })
          .eq("user_id", targetUserId);
        if (activateError) {
          throw new HttpError(500, activateError.message);
        }
      } else if (current.active_role === role) {
        const { error: scopeError } = await admin
          .from("user_profiles")
          .update({ jurisdiction, post_id: postId })
          .eq("user_id", targetUserId);
        if (scopeError) {
          throw new HttpError(500, scopeError.message);
        }
      }

      await auditAdminAction(admin, callerData.user.id, body.action, {
        target_user_id: targetUserId,
        email,
        role,
        jurisdiction,
        post_id: postId,
      });
      return response({
        success: true,
        message: body.action === "invite" ? "Invitation sent." : "Role assigned.",
      });
    }

    if (
      body.action === "revoke_access" ||
      body.action === "restore_access" ||
      body.action === "delete_user" ||
      body.action === "reset_password"
    ) {
      const email = normalizedEmail(body.email);
      const { data: target, error: targetError } = await admin
        .from("user_profiles")
        .select("user_id")
        .eq("email", email)
        .maybeSingle();
      if (targetError || !target) {
        throw new HttpError(404, "No user account was found for that email.");
      }
      if (target.user_id === callerData.user.id && body.action !== "reset_password") {
        throw new HttpError(400, "You cannot revoke, restore, or delete your own account.");
      }

      if (body.action === "revoke_access" || body.action === "restore_access") {
        const { error } = await admin
          .from("user_profiles")
          .update({ is_active: body.action === "restore_access" })
          .eq("user_id", target.user_id);
        if (error) throw new HttpError(400, error.message);
        await auditAdminAction(admin, callerData.user.id, body.action, {
          target_user_id: target.user_id,
          email,
        });
        return response({
          success: true,
          message: body.action === "restore_access" ? "Access restored." : "Access revoked.",
        });
      }

      if (body.action === "delete_user") {
        const { error } = await admin.auth.admin.deleteUser(target.user_id);
        if (error) throw new HttpError(400, error.message);
        await auditAdminAction(admin, callerData.user.id, body.action, {
          target_user_id: target.user_id,
          email,
        });
        return response({ success: true, message: "User account deleted." });
      }

      const publicAuth = createClient(supabaseUrl, anonKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      });
      const { error } = await publicAuth.auth.resetPasswordForEmail(email, {
        redirectTo: resetUrl(),
      });
      if (error) throw new HttpError(400, error.message);
      await auditAdminAction(admin, callerData.user.id, body.action, {
        target_user_id: target.user_id,
        email,
      });
      return response({ success: true, message: "Password reset email sent." });
    }

    throw new HttpError(400, "Unsupported user-management action.");
  } catch (error) {
    if (error instanceof HttpError) {
      return response({ error: error.message }, error.status);
    }
    return response({
      error: error instanceof Error ? error.message : "The request failed.",
    }, 500);
  }
});
