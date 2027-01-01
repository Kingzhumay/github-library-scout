import { MessageCircle, Pencil, Phone } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { dialogClass } from "@/components/owner/BranchSettingsDialog";
import { ViewableAvatar } from "@/components/owner/StudentAvatar";
import { StudentTimer } from "@/components/owner/StudentTimer";
import { StudentPinButton } from "@/components/owner/StudentPinButton";
import { StudentPhoneChips, StudentPhoneReset } from "@/components/owner/StudentPhoneInfo";
import type { StudentPhoneInfo } from "@/lib/student-phones";
import { formatDate } from "@/lib/admin-data";
import { formatINR, whatsappUrl } from "@/lib/booking-helpers";
import { useMessages } from "@/lib/use-messages";
import type { StudentRow } from "@/lib/student-helpers";
import type { StudentMoney } from "@/lib/student-queries";
import { cn } from "@/lib/utils";

/** Students → tap a student: everything about them in one place, with Edit / Call / WhatsApp. */
export function StudentDetailsDialog({
  student,
  photoUrl,
  money,
  soonDays,
  canEdit,
  library,
  phoneInfo,
  branchId,
  onOpenChange,
  onEdit,
}: {
  student: StudentRow | null;
  photoUrl: string | null | undefined;
  money: StudentMoney | undefined;
  soonDays: number;
  canEdit: boolean;
  /** Library / branch name for the PIN WhatsApp text. */
  library?: string;
  /** 8.4c: shared phone / phone changed (undefined = never had a phone). */
  phoneInfo?: StudentPhoneInfo | undefined;
  /** 8.4c: branch of the student, for Reset phone. */
  branchId?: string;
  onOpenChange: (open: boolean) => void;
  onEdit: (s: StudentRow) => void;
}) {
  const { t, i18n } = useTranslation();
  const s = student;
  const msg = useMessages();
  const due = money?.due ?? 0;
  const waKeys = ["welcome", "rules", due > 0 ? "fee" : "renew"] as const;
  const vars = {
    name: s?.name ?? "",
    amount: formatINR(due),
    date: money?.till ? formatDate(money.till, i18n.language) : "",
    seat: money?.seat ?? "",
  };
  const rows: [string, string][] = s
    ? [
        [t("students.phone"), s.phone ? `+91 ${s.phone}` : "—"],
        [t("students.exam"), s.target_exam || "—"],
        [t("students.address"), s.address || "—"],
        [t("students.joined"), formatDate(s.joined_on, i18n.language)],
        [t("students.status"), t(`x26.student.status.${s.status}`)],
        [t("x26.student.seat"), money?.seat ? t("seats.seatTitle", { seat: money.seat }) : "—"],
        [t("x26.student.validTill"), money?.till ? formatDate(money.till, i18n.language) : "—"],
        [t("x26.student.paid"), formatINR(money?.paid ?? 0)],
        [t("x26.student.due"), formatINR(money?.due ?? 0)],
        [t("x26.student.bookings"), String(money?.bookings ?? 0)],
      ]
    : [];

  return (
    <Dialog open={!!s} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t("libraries.close")} className={dialogClass}>
        <DialogHeader className="pr-6 text-left">
          <DialogTitle className="sr-only">{t("x26.student.title")}</DialogTitle>
          <DialogDescription className="sr-only">{t("x26.student.help")}</DialogDescription>
        </DialogHeader>
        {s && (
          <>
            <div className="flex items-center gap-4">
              <ViewableAvatar
                name={s.name}
                url={photoUrl}
                student={s}
                className="size-20 text-xl"
              />
              <div className="min-w-0">
                <p className="text-xl font-bold break-words">{s.name}</p>
                <div className="mt-1 flex flex-wrap gap-1">
                  {money?.till && <StudentTimer end={money.till} soonDays={soonDays} />}
                  {(money?.due ?? 0) > 0 && (
                    <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-400">
                      {t("students.money.due", { amount: formatINR(money!.due) })}
                    </span>
                  )}
                  <StudentPhoneChips info={phoneInfo} />
                </div>
              </div>
            </div>
            <dl className="bg-muted divide-border divide-y rounded-xl px-4 text-sm">
              {rows.map(([k, v]) => (
                <div key={k} className="flex justify-between gap-4 py-2.5">
                  <dt className="text-muted-foreground shrink-0">{k}</dt>
                  <dd className={cn("min-w-0 text-right font-medium break-words")}>{v}</dd>
                </div>
              ))}
            </dl>
            <DialogFooter className="flex-row flex-wrap gap-2 sm:justify-start">
              {s.phone && (
                <>
                  <Button asChild variant="outline" className="min-h-11 flex-1 rounded-full">
                    <a href={`tel:+91${s.phone}`}>
                      <Phone strokeWidth={1.75} aria-hidden />
                      {t("x26.student.call")}
                    </a>
                  </Button>
                  <Button asChild variant="outline" className="min-h-11 flex-1 rounded-full">
                    <a href={whatsappUrl(s.phone, "")} target="_blank" rel="noreferrer">
                      <MessageCircle strokeWidth={1.75} aria-hidden />
                      {t("x27.msg.chat")}
                    </a>
                  </Button>
                  <div className="w-full space-y-2 rounded-2xl border border-[#25D366]/40 bg-[#25D366]/10 p-3">
                    <p className="text-sm font-semibold">{t("x27.msg.send")}</p>
                    <div className="grid grid-cols-2 gap-2">
                      {waKeys.map((k) => (
                        <a
                          key={k}
                          href={whatsappUrl(s.phone, msg(k, vars))}
                          target="_blank"
                          rel="noreferrer"
                          className="bg-background flex min-h-11 items-center justify-center gap-1.5 rounded-full border px-3 text-center text-xs font-semibold last:col-span-2"
                        >
                          <MessageCircle
                            className="size-4 shrink-0 text-[#128C4A]"
                            strokeWidth={1.75}
                            aria-hidden
                          />
                          {t(`x27.msg.${k}`)}
                        </a>
                      ))}
                    </div>
                  </div>
                </>
              )}
              {canEdit && !s.deleted_at && s.phone && (
                <StudentPinButton
                  key={s.id}
                  studentId={s.id}
                  name={s.name}
                  phone={s.phone}
                  library={library ?? ""}
                />
              )}
              {canEdit && !s.deleted_at && phoneInfo && branchId && (
                <StudentPhoneReset
                  key={`ph-${s.id}`}
                  studentId={s.id}
                  branchId={branchId}
                  name={s.name}
                />
              )}
              {canEdit && !s.deleted_at && (
                <Button
                  className="min-h-11 w-full rounded-full"
                  onClick={() => {
                    onOpenChange(false);
                    onEdit(s);
                  }}
                >
                  <Pencil strokeWidth={1.75} aria-hidden />
                  {t("x26.student.edit")}
                </Button>
              )}
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
