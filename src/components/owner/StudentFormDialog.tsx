import { useEffect, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { todayIST } from "@/lib/admin-data";
import { setupErrorCode } from "@/lib/seat-helpers";
import {
  studentPayload,
  validateStudent,
  type StudentInput,
  type StudentRow,
  type StudentStatus,
} from "@/lib/student-helpers";
import { getSupabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { dialogClass } from "./BranchSettingsDialog";

const blank = (): StudentInput => ({
  name: "",
  phone: "",
  address: "",
  target_exam: "",
  joined_on: todayIST(),
});

export function StudentFormDialog({
  open,
  onOpenChange,
  branchId,
  student,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  branchId: string;
  /** null = add a new student */
  student: StudentRow | null;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [form, setForm] = useState<StudentInput>(blank);
  const [status, setStatus] = useState<StudentStatus>("active");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setStatus(student?.status ?? "active");
    setForm(
      student
        ? {
            name: student.name,
            phone: student.phone ?? "",
            address: student.address ?? "",
            target_exam: student.target_exam ?? "",
            joined_on: student.joined_on,
          }
        : blank(),
    );
  }, [open, student]);

  const set = (key: keyof StudentInput) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const invalid = validateStudent(form);
    if (invalid) return setError(t(`students.invalid.${invalid}`));
    const supabase = getSupabase();
    if (!supabase) return setError(t("setup.err.FAILED"));
    setBusy(true);
    setError(null);
    const payload = studentPayload(form);
    const { error: err } = student
      ? await supabase
          .from("students")
          .update({ ...payload, status })
          .eq("id", student.id)
      : await supabase.from("students").insert({ ...payload, branch_id: branchId });
    setBusy(false);
    if (err) return setError(t(`setup.err.${setupErrorCode(err)}`));
    toast.success(student ? t("students.updated") : t("students.added"));
    await queryClient.invalidateQueries({ queryKey: ["students", branchId] });
    onOpenChange(false);
  };

  const field = (key: keyof StudentInput, label: string, props: Record<string, unknown> = {}) => (
    <div className="space-y-1.5">
      <Label htmlFor={`st-${key}`}>{label}</Label>
      <Input
        id={`st-${key}`}
        value={form[key]}
        onChange={set(key)}
        className="min-h-11"
        {...props}
      />
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className={dialogClass}>
        <DialogHeader>
          <DialogTitle>{student ? t("students.editTitle") : t("students.addTitle")}</DialogTitle>
          <DialogDescription>{t("students.formHelp")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          {field("name", t("students.name"), { autoComplete: "off", required: true })}
          {field("phone", t("students.phone"), { inputMode: "tel", autoComplete: "off" })}
          {field("target_exam", t("students.exam"), { placeholder: t("students.examHint") })}
          {field("address", t("students.address"))}
          {field("joined_on", t("students.joined"), { type: "date" })}
          {student && (
            <div className="space-y-1.5">
              <span className="text-sm font-medium">{t("students.status")}</span>
              <div className="flex gap-2" role="radiogroup">
                {(["active", "left"] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    role="radio"
                    aria-checked={status === s}
                    onClick={() => setStatus(s)}
                    className={cn(
                      "min-h-11 flex-1 rounded-full text-sm font-semibold",
                      status === s ? "bg-primary text-primary-foreground" : "bg-muted",
                    )}
                  >
                    {t(`students.tab.${s}`)}
                  </button>
                ))}
              </div>
            </div>
          )}
          {error && (
            <p className="text-destructive text-sm" role="alert">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="submit" className="min-h-11 rounded-full px-6" disabled={busy}>
              {busy && <Loader2 className="animate-spin" aria-hidden />}
              {t("students.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
