import { createServerFn } from "@tanstack/react-start";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { serverEnv } from "@/lib/server-env";
import { isMissingColumn } from "@/lib/db-errors";
import { serviceOn, type ServiceOrg } from "@/lib/suspend-services";
import { bumpStudentAttempt } from "@/lib/booking-guard";
import { assertAllowed, checkRateLimits, requestIp, studentLoginChecks } from "@/lib/rate-limit";
import {
  afterWrongPin,
  decideCheckinPin,
  decideLogin,
  decidePhone,
  deviceHash,
  phoneFullCount,
  lockAfterWrong,
  generatePin,
  isValidPin,
  sameHex,
  setStudentPinInput,
  studentAuthEmail,
  studentAuthPassword,
  studentLoginInput,
  studentPinCheck,
  resetPhonePatch,
  resetStudentPhoneInput,
  sessionStillValid,
  studentActionInput,
  studentSessionTag,
  libraryState,
  type LibraryState,
  type LoginCandidate,
} from "@/lib/student-login-helpers";

/**
 * Step 8.2a — student login on the Worker. Secrets (Worker only, never in the browser):
 * STUDENT_PIN_PEPPER (Supabase password HMAC), STUDENT_PIN_CHECK_KEY (pin_check HMAC).
 */

const todayIST = () => new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10);

async function env() {
  const url =
    (import.meta.env["VITE_SUPABASE_URL"] as string | undefined) ??
    (await serverEnv("VITE_SUPABASE_URL"));
  const anonKey =
    (import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] as string | undefined) ??
    (await serverEnv("VITE_SUPABASE_PUBLISHABLE_KEY"));
  const [serviceKey, pepper, checkKey] = await Promise.all([
    serverEnv("SUPABASE_SERVICE_ROLE_KEY"),
    serverEnv("STUDENT_PIN_PEPPER"),
    serverEnv("STUDENT_PIN_CHECK_KEY"),
  ]);
  if (!url || !anonKey || !serviceKey || !pepper || !checkKey) throw new Error("LP_NOT_CONFIGURED");
  const admin = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return { url, anonKey, admin, pepper, checkKey };
}

/** Library columns the student Worker reads (8.8b adds the "kept on during suspend" list). */
const ORG_COLS = "name, deleted_at, suspended, plan_expiry";

/**
 * 8.8b: read with `suspend_keep_on`; before the 8.8a SQL runs that column is missing, so the
 * same read runs again without it (suspend then closes the student app, as before).
 */
async function withKeepOnFallback<T extends { error: { code?: string; message?: string } | null }>(
  run: (orgCols: string) => PromiseLike<T>,
): Promise<T> {
  const first = await run(`${ORG_COLS}, suspend_keep_on`);
  if (first.error && isMissingColumn(first.error, "suspend_keep_on")) return run(ORG_COLS);
  return first;
}

/** Owner (or staff with "add students") of the student's library; Students service on (8.8b). */
async function assertCanManage(admin: SupabaseClient, accessToken: string, studentId: string) {
  const { data: caller, error } = await admin.auth.getUser(accessToken);
  if (error || !caller.user) throw new Error("LP_UNAUTHORIZED");
  const { data: profile } = await admin
    .from("profiles")
    .select("role, org_id")
    .eq("user_id", caller.user.id)
    .maybeSingle();
  if (!profile?.org_id || (profile.role !== "owner" && profile.role !== "staff"))
    throw new Error("LP_FORBIDDEN");

  const { data: st } = await admin
    .from("students")
    .select("id, branch_id, deleted_at, branch:branches(org_id)")
    .eq("id", studentId)
    .maybeSingle();
  const row = st as unknown as {
    branch_id: string;
    deleted_at: string | null;
    branch: { org_id: string } | null;
  } | null;
  if (!row || row.deleted_at || row.branch?.org_id !== profile.org_id)
    throw new Error("LP_NOT_FOUND");

  if (profile.role === "staff") {
    const { data: perm } = await admin
      .from("staff_permissions")
      .select("branch_ids, can_add_students")
      .eq("user_id", caller.user.id)
      .maybeSingle();
    if (!perm?.can_add_students || !(perm.branch_ids as string[]).includes(row.branch_id))
      throw new Error("LP_FORBIDDEN");
  }
  // 8.8b: PIN set / reset is the "Students" service (kept on during suspend = allowed).
  let orgRes = await admin
    .from("organizations")
    .select("suspended, plan_expiry, deleted_at, suspend_keep_on")
    .eq("id", profile.org_id)
    .maybeSingle();
  if (orgRes.error && isMissingColumn(orgRes.error, "suspend_keep_on"))
    orgRes = await admin
      .from("organizations")
      .select("suspended, plan_expiry, deleted_at")
      .eq("id", profile.org_id)
      .maybeSingle();
  if (!serviceOn(orgRes.data as ServiceOrg | null, "students", todayIST()))
    throw new Error("LP_LOCKED");
  return { userId: caller.user.id, orgId: profile.org_id as string };
}

/**
 * Owner / staff sets or resets a student's PIN. Creates the student's login the first
 * time. Returns the PIN once so the owner can share it on WhatsApp; it is never stored.
 * A reset raises session_version and clears the PIN lock.
 */
export const setStudentPin = createServerFn({ method: "POST" })
  .validator((input: unknown) => setStudentPinInput.parse(input))
  .handler(async ({ data }): Promise<{ success: true; pin: string; created: boolean }> => {
    const e = await env();
    const who = await assertCanManage(e.admin, data.accessToken, data.studentId);
    const pin = data.pin ?? generatePin();
    const password = await studentAuthPassword(e.pepper, data.studentId, pin);
    const pinCheck = await studentPinCheck(e.checkKey, data.studentId, pin);

    const { data: existing } = await e.admin
      .from("student_logins")
      .select("user_id, session_version")
      .eq("student_id", data.studentId)
      .maybeSingle();

    let userId = (existing?.user_id as string | null) ?? null;
    let created = false;
    if (userId) {
      const { error } = await e.admin.auth.admin.updateUserById(userId, { password });
      if (error) throw new Error("LP_FAILED");
    } else {
      const { data: u, error } = await e.admin.auth.admin.createUser({
        email: studentAuthEmail(data.studentId),
        password,
        email_confirm: true,
        app_metadata: { role: "student" },
      });
      if (error || !u.user) throw new Error("LP_FAILED");
      userId = u.user.id;
      created = true;
      const { error: pErr } = await e.admin.from("profiles").insert({
        user_id: userId,
        role: "student",
        org_id: who.orgId,
        must_change_password: false,
      });
      if (pErr) {
        await e.admin.auth.admin.deleteUser(userId);
        throw new Error("LP_FAILED");
      }
    }

    const row = {
      student_id: data.studentId,
      user_id: userId,
      pin_check: pinCheck,
      pin_set_at: new Date().toISOString(),
      session_version: existing ? Number(existing.session_version) + 1 : 1,
      pin_fail_count: 0,
      pin_locked_until: null,
    };
    const { error: lErr } = await e.admin
      .from("student_logins")
      .upsert(row, { onConflict: "student_id" });
    if (lErr) {
      if (created) await e.admin.auth.admin.deleteUser(userId);
      throw new Error("LP_FAILED");
    }
    await e.admin.from("audit_log").insert({
      org_id: who.orgId,
      user_id: who.userId,
      action: created ? "student_pin_set" : "student_pin_reset",
      entity: "students",
      entity_id: data.studentId,
    });
    return { success: true, pin, created };
  });

export type StudentLoginResult =
  | {
      kind: "ok";
      studentId: string;
      /** Shown on the "Logged in" card right after login (no extra call). */
      name: string;
      library: string;
      /** 9.1b: the student's branch → the Seat tab shows its public seat map. */
      branchId: string;
      session: { access_token: string; refresh_token: string; expires_at: number | null };
      /** 8.4b: moved to this phone just now (old phone logged out). */
      moved: boolean;
      /** 8.5a: send back with every student action (proves this login's session_version). */
      sessionTag: string;
      /** 8.7b: library suspended / plan expired → the app shows a message, actions off. */
      libraryState: LibraryState;
    }
  | { kind: "choose"; options: { studentId: string; name: string; library: string }[] }
  | { kind: "locked"; until: string }
  /** 8.4b: this phone already has `count` students of the library (owner setting 1–3). */
  | { kind: "phoneFull"; count: number }
  /** 8.4b: moved phone within 30 days → owner "Reset phone". `nextAt` = self move works again. */
  | { kind: "needOwner"; nextAt: string };

/**
 * Phone + PIN → Supabase session. Wrong phone and wrong PIN give the same error
 * (LP_BAD_LOGIN). Several matching students (shared phone, same PIN) → chooser.
 */
export const studentLogin = createServerFn({ method: "POST" })
  .validator((input: unknown) => studentLoginInput.parse(input))
  .handler(async ({ data }): Promise<StudentLoginResult> => {
    // 8.6a: per-IP + per-phone counters first (Cloudflare, free) — a spammer never reaches Supabase.
    assertAllowed(await checkRateLimits(studentLoginChecks(await requestIp(), data.phone)));
    const e = await env();
    const { data: studs } = await withKeepOnFallback((org) =>
      e.admin
        .from("students")
        .select(`id, name, branch_id, branch:branches(org:organizations(${org}))`)
        .eq("phone", data.phone)
        .is("deleted_at", null)
        .limit(10),
    );
    const list = (studs ?? []) as unknown as {
      id: string;
      name: string;
      branch_id: string;
      branch: {
        org: {
          name: string;
          deleted_at: string | null;
          suspended?: boolean | null;
          plan_expiry?: string | null;
          suspend_keep_on?: unknown;
        } | null;
      } | null;
    }[];
    const live = list.filter((s) => s.branch?.org && !s.branch.org.deleted_at);
    if (live.length === 0) throw new Error("LP_BAD_LOGIN");

    const { data: logins } = await e.admin
      .from("student_logins")
      .select("student_id, user_id, pin_check, pin_fail_count, pin_locked_until")
      .in(
        "student_id",
        live.map((s) => s.id),
      )
      .not("user_id", "is", null)
      .not("pin_check", "is", null);
    const byId = new Map((logins ?? []).map((l) => [l.student_id as string, l]));

    const cands: LoginCandidate[] = [];
    for (const s of live) {
      const l = byId.get(s.id);
      if (!l) continue;
      const check = await studentPinCheck(e.checkKey, s.id, data.pin);
      cands.push({
        studentId: s.id,
        name: s.name,
        library: s.branch!.org!.name,
        pinOk: sameHex(check, String(l.pin_check)),
        failCount: Number(l.pin_fail_count ?? 0),
        lockedUntil: (l.pin_locked_until as string | null) ?? null,
      });
    }
    if (cands.length === 0) throw new Error("LP_BAD_LOGIN");

    const now = Date.now();
    const decision = decideLogin(cands, now, data.studentId);
    const open = cands.filter((c) => !c.lockedUntil || Date.parse(c.lockedUntil) <= now);

    // Right PIN → its count back to 0. Only when NO open login matched is it a wrong PIN:
    // then +1 (lock 5 → 15 → 30 → 60 min, 8.3) on each open login of this phone. A sibling's daily login
    // never counts against the other sibling.
    const anyOk = open.some((c) => c.pinOk);
    const after = new Map<string, string | null>();
    const bumps: Promise<unknown>[] = [];
    for (const c of open) {
      if (anyOk && !c.pinOk) continue;
      const wrong = c.pinOk ? null : afterWrongPin(c.failCount, now);
      if (wrong) after.set(c.studentId, wrong.lockedUntil);
      // 8.6b: wrong PIN → +1 on this student's daily fake-attempt count (best effort, in parallel).
      if (wrong) bumps.push(bumpStudentAttempt(e.admin, c.studentId));
      const patch = wrong
        ? { pin_fail_count: wrong.failCount, pin_locked_until: wrong.lockedUntil }
        : { pin_fail_count: 0, pin_locked_until: null };
      if (c.pinOk && c.failCount === 0 && !c.lockedUntil) continue;
      await e.admin.from("student_logins").update(patch).eq("student_id", c.studentId);
    }
    await Promise.all(bumps);

    if (decision.kind === "none") {
      // 8.3: this wrong PIN started a lock on every login of this phone → countdown now.
      if (!anyOk && after.size > 0) {
        const until = lockAfterWrong(
          cands.map((c) => ({
            lockedUntil: after.has(c.studentId) ? after.get(c.studentId)! : c.lockedUntil,
          })),
          now,
        );
        if (until) return { kind: "locked", until };
      }
      throw new Error("LP_BAD_LOGIN");
    }
    if (decision.kind !== "ok") return decision;

    // 8.4b — phone check (only after a right PIN; a wrong PIN never touches the phone).
    const { data: lr } = await e.admin
      .from("student_logins")
      .select("device_hash, phone_moved_at, session_version")
      .eq("student_id", decision.studentId)
      .maybeSingle();
    if (!lr) throw new Error("LP_FAILED");
    const hash = await deviceHash(data.deviceKey);
    const step = decidePhone(
      {
        storedHash: (lr.device_hash as string | null) ?? null,
        newHash: hash,
        movedAt: (lr.phone_moved_at as string | null) ?? null,
      },
      now,
    );
    if (step.kind === "needOwner") return step;
    const version = Number(lr.session_version ?? 0) + (step.kind === "move" ? 1 : 0);
    if (step.kind !== "same") {
      const at = new Date(now).toISOString();
      const patch =
        step.kind === "bind"
          ? { device_hash: hash }
          : {
              device_hash: hash,
              phone_moved_at: at,
              phone_changed_at: at,
              // Old phone's login stops working at once (every Worker action checks this).
              session_version: Number(lr.session_version ?? 0) + 1,
            };
      const { error: bErr } = await e.admin
        .from("student_logins")
        .update(patch)
        .eq("student_id", decision.studentId);
      if (bErr) {
        const full = phoneFullCount(bErr.message);
        if (full !== null) return { kind: "phoneFull", count: full };
        throw new Error("LP_FAILED");
      }
    }

    const anon = createClient(e.url, e.anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: signed, error } = await anon.auth.signInWithPassword({
      email: studentAuthEmail(decision.studentId),
      password: await studentAuthPassword(e.pepper, decision.studentId, data.pin),
    });
    if (error || !signed.session) throw new Error("LP_FAILED");
    if (step.kind === "move") {
      // Sign out every other session of this student (the old phone), keep this one.
      await e.admin.auth.admin.signOut(signed.session.access_token, "others").catch(() => {});
    }
    const me = cands.find((c) => c.studentId === decision.studentId);
    return {
      kind: "ok",
      moved: step.kind === "move",
      studentId: decision.studentId,
      name: me?.name ?? "",
      library: me?.library ?? "",
      branchId: live.find((x) => x.id === decision.studentId)?.branch_id ?? "",
      libraryState: libraryState(
        live.find((x) => x.id === decision.studentId)?.branch?.org,
        todayIST(),
      ),
      sessionTag: await studentSessionTag(e.checkKey, decision.studentId, version),
      session: {
        access_token: signed.session.access_token,
        refresh_token: signed.session.refresh_token,
        expires_at: signed.session.expires_at ?? null,
      },
    };
  });

/**
 * Step 8.4c — owner / staff (same rights as Set / Reset PIN) taps "Reset phone".
 * Phone unbound, "Phone changed on" = now, session_version +1 (old logins stop at once,
 * 8.5 checks it on every Worker action), and every open session of the student is signed
 * out (best effort). The student's next login binds the phone afresh (not a self move).
 */
export const resetStudentPhone = createServerFn({ method: "POST" })
  .validator((input: unknown) => resetStudentPhoneInput.parse(input))
  .handler(async ({ data }): Promise<{ success: true }> => {
    const e = await env();
    const who = await assertCanManage(e.admin, data.accessToken, data.studentId);
    const { data: lr } = await e.admin
      .from("student_logins")
      .select("user_id, session_version")
      .eq("student_id", data.studentId)
      .maybeSingle();
    if (!lr) throw new Error("LP_NOT_FOUND");
    const { error } = await e.admin
      .from("student_logins")
      .update(resetPhonePatch(lr.session_version, Date.now()))
      .eq("student_id", data.studentId);
    if (error) throw new Error("LP_FAILED");
    if (lr.user_id) await signOutEverywhere(e, data.studentId);
    await e.admin.from("audit_log").insert({
      org_id: who.orgId,
      user_id: who.userId,
      action: "student_phone_reset",
      entity: "students",
      entity_id: data.studentId,
    });
    return { success: true };
  });

/**
 * Sign out all sessions of a student without knowing the PIN: a one-time admin link gives
 * a short session, and a "global" sign-out with it ends every refresh token of that user.
 * Never throws; session_version (+1 above) is what really blocks the old phone.
 */
async function signOutEverywhere(e: Awaited<ReturnType<typeof env>>, studentId: string) {
  try {
    const { data: link, error } = await e.admin.auth.admin.generateLink({
      type: "magiclink",
      email: studentAuthEmail(studentId),
    });
    const tokenHash = link?.properties?.hashed_token;
    if (error || !tokenHash) return;
    const anon = createClient(e.url, e.anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: v } = await anon.auth.verifyOtp({ type: "magiclink", token_hash: tokenHash });
    if (v.session) await e.admin.auth.admin.signOut(v.session.access_token, "global");
  } catch {
    /* best effort */
  }
}

/**
 * Step 8.5a — every student Worker action starts here (check-in, check-out, booking, leave,
 * "I was present" in later steps). Valid token + student login + tag matches the current
 * session_version + still the bound phone + student / library not deleted; else
 * LP_SESSION_ENDED (the phone then logs out and shows "log in again").
 */
export async function assertStudentSession(
  e: Awaited<ReturnType<typeof env>>,
  input: { accessToken: string; sessionTag: string; deviceKey: string },
) {
  const { data: caller, error } = await e.admin.auth.getUser(input.accessToken);
  if (error || !caller.user) throw new Error("LP_SESSION_ENDED");
  const { data: lr } = await e.admin
    .from("student_logins")
    .select("student_id, session_version, device_hash")
    .eq("user_id", caller.user.id)
    .maybeSingle();
  if (!lr) throw new Error("LP_SESSION_ENDED");
  const studentId = lr.student_id as string;
  const { data: st } = await withKeepOnFallback((org) =>
    e.admin
      .from("students")
      .select(`id, name, branch_id, deleted_at, branch:branches(org:organizations(${org}))`)
      .eq("id", studentId)
      .maybeSingle(),
  );
  const row = st as unknown as {
    name: string;
    branch_id: string;
    deleted_at: string | null;
    branch: {
      org: {
        name: string;
        deleted_at: string | null;
        suspended?: boolean | null;
        plan_expiry?: string | null;
        suspend_keep_on?: unknown;
      } | null;
    } | null;
  } | null;
  const tag = await studentSessionTag(e.checkKey, studentId, lr.session_version);
  const ok = sessionStillValid({
    gone: !row || !!row.deleted_at || !row.branch?.org || !!row.branch.org.deleted_at,
    tagOk: sameHex(tag, input.sessionTag),
    storedHash: (lr.device_hash as string | null) ?? null,
    hash: await deviceHash(input.deviceKey),
  });
  if (!ok || !row) throw new Error("LP_SESSION_ENDED");
  return {
    userId: caller.user.id,
    studentId,
    branchId: row.branch_id,
    name: row.name,
    library: row.branch!.org!.name,
    /** 8.7b — Step 9–11 actions: `assertLibraryLive(s.libraryState)` right after this. */
    libraryState: libraryState(row.branch!.org, todayIST()),
  };
}

export type StudentSessionResult =
  | { kind: "ok"; name: string; library: string; branchId: string; libraryState: LibraryState }
  | { kind: "ended" };

/** 8.5a — the student screen asks on open / when it comes back: is my login still valid? */
export const studentSession = createServerFn({ method: "POST" })
  .validator((input: unknown) => studentActionInput.parse(input))
  .handler(async ({ data }): Promise<StudentSessionResult> => {
    const e = await env();
    try {
      const s = await assertStudentSession(e, data);
      return {
        kind: "ok",
        name: s.name,
        library: s.library,
        branchId: s.branchId,
        libraryState: s.libraryState,
      };
    } catch (err) {
      if (err instanceof Error && err.message === "LP_SESSION_ENDED") return { kind: "ended" };
      throw err;
    }
  });

/**
 * 8.5b — "PIN at every check-in". Step 10's check-in / check-out calls this right after
 * assertStudentSession, in the same request (no extra call from the phone).
 * Setting off (or PIN right) → { kind: "ok" }. Locked, or this wrong PIN started a lock →
 * { kind: "locked", until }. Wrong PIN → LP_BAD_PIN, no PIN → LP_PIN_NEEDED.
 * Wrong PINs share the login screen's count / lock (student_logins.pin_fail_count, 8.3).
 * Before the 8.5b SQL is run the column is missing → treated as on (safer default).
 */
export async function assertStudentPin(
  e: Awaited<ReturnType<typeof env>>,
  studentId: string,
  pin: string | null | undefined,
  branchId: string,
): Promise<{ kind: "ok" } | { kind: "locked"; until: string }> {
  const { data: br, error: brErr } = await e.admin
    .from("branches")
    .select("pin_every_checkin")
    .eq("id", branchId)
    .maybeSingle();
  if (brErr && !isMissingColumn(brErr, "pin_every_checkin")) throw new Error("LP_FAILED");
  const required = brErr
    ? true
    : (br as { pin_every_checkin?: unknown } | null)?.pin_every_checkin !== false;
  if (!required) return { kind: "ok" };

  const { data: lr } = await e.admin
    .from("student_logins")
    .select("pin_check, pin_fail_count, pin_locked_until")
    .eq("student_id", studentId)
    .maybeSingle();
  if (!lr?.pin_check) throw new Error("LP_SESSION_ENDED");
  const hasPin = typeof pin === "string" && isValidPin(pin);
  const pinOk =
    hasPin && sameHex(await studentPinCheck(e.checkKey, studentId, pin), String(lr.pin_check));
  const now = Date.now();
  const d = decideCheckinPin(
    {
      required,
      hasPin,
      pinOk,
      failCount: Number(lr.pin_fail_count ?? 0),
      lockedUntil: (lr.pin_locked_until as string | null) ?? null,
    },
    now,
  );
  switch (d.kind) {
    case "skip":
      return { kind: "ok" };
    case "ok":
      if (d.clear) {
        await e.admin
          .from("student_logins")
          .update({ pin_fail_count: 0, pin_locked_until: null })
          .eq("student_id", studentId);
      }
      return { kind: "ok" };
    case "locked":
      return d;
    case "needPin":
      throw new Error("LP_PIN_NEEDED");
    case "wrong":
      await Promise.all([
        e.admin
          .from("student_logins")
          .update({ pin_fail_count: d.failCount, pin_locked_until: d.lockedUntil })
          .eq("student_id", studentId),
        bumpStudentAttempt(e.admin, studentId), // 8.6b daily fake-attempt count (best effort)
      ]);
      if (d.lockedUntil) return { kind: "locked", until: d.lockedUntil };
      throw new Error("LP_BAD_PIN");
  }
}
