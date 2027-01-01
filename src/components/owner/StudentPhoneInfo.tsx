import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, Smartphone } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/admin-data";
import { getSupabase } from "@/lib/supabase";
import { resetStudentPhone } from "@/lib/student-login.functions";
import { studentErrorCode } from "@/lib/student-pin-share";
import { studentPhonesKey, type StudentPhoneInfo } from "@/lib/student-phones";
import { cn } from "@/lib/utils";

const chip = "rounded-full px-2 py-0.5 text-[11px] font-medium";

/** Step 8.4c — "Shared phone" + "Phone changed on <date>" chips (student card and details). */
export function StudentPhoneChips({ info }: { info: StudentPhoneInfo | undefined }) {
  const { t, i18n } = useTranslation();
  if (!info || (!info.shared && !info.changedOn)) return null;
  return (
    <>
      {info.shared && (
        <span className={cn(chip, "bg-violet-500/10 text-violet-700 dark:text-violet-400")}>
          {t("x84c.shared")}
        </span>
      )}
      {info.changedOn && (
        <span className={cn(chip, "bg-muted")}>
          {t("x84c.changedOn", { date: formatDate(info.changedOn, i18n.language) })}
        </span>
      )}
    </>
  );
}

/** Step 8.4c — one-tap "Reset phone" (owner / staff with add-students, like Set / Reset PIN). */
export function StudentPhoneReset({
  studentId,
  branchId,
  name,
}: {
  studentId: string;
  branchId: string;
  name: string;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const call = useServerFn(resetStudentPhone);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    if (!window.confirm(t("x84c.confirm", { name }))) return;
    setBusy(true);
    setError(null);
    try {
      const { data } = (await getSupabase()?.auth.getSession()) ?? { data: { session: null } };
      const token = data.session?.access_token;
      if (!token) throw new Error("LP_UNAUTHORIZED");
      await call({ data: { accessToken: token, studentId } });
      toast.success(t("x84c.done"));
      await queryClient.invalidateQueries({ queryKey: studentPhonesKey(branchId) });
    } catch (err) {
      setError(t(`x82.err.${studentErrorCode(err)}`));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="w-full space-y-1">
      <Button
        variant="outline"
        className="min-h-11 w-full rounded-full"
        disabled={busy}
        onClick={run}
      >
        {busy ? (
          <Loader2 className="animate-spin" strokeWidth={1.75} aria-hidden />
        ) : (
          <Smartphone strokeWidth={1.75} aria-hidden />
        )}
        {t("x84c.reset")}
      </Button>
      <p className="text-muted-foreground text-center text-xs">{t("x84c.resetHelp")}</p>
      {error && (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      )}
    </div>
  );
}
