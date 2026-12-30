import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Camera, ImagePlus, Loader2, X } from "lucide-react";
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
import {
  compressStudentPhoto,
  uploadStudentPhoto,
  useStudentPhotoUrls,
} from "@/lib/student-photos";
import { photoErrorCode } from "@/lib/photo-helpers";
import { dialogClass } from "./BranchSettingsDialog";
import { StudentAvatar } from "./StudentAvatar";
import type { StudentLite } from "@/lib/booking-queries";
import { showSaveError } from "@/lib/save-guard";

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
  offerBooking = false,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  branchId: string;
  /** null = add a new student */
  student: StudentRow | null;
  /** New student: show "Book a seat now" (on by default). */
  offerBooking?: boolean;
  /** Called after a new student is saved; the parent may open the booking form. */
  onCreated?: ((s: StudentLite, bookNow: boolean) => void) | undefined;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [form, setForm] = useState<StudentInput>(blank);
  const [status, setStatus] = useState<StudentStatus>("active");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<{ photo: Blob; thumb: Blob } | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [compressing, setCompressing] = useState(false);
  const [bookNow, setBookNow] = useState(true);
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const current = useStudentPhotoUrls(open && student ? [student] : [], "full");

  useEffect(() => {
    if (!preview) return;
    return () => URL.revokeObjectURL(preview);
  }, [preview]);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setPicked(null);
    setPreview(null);
    setStatus(student?.status ?? "active");
    setBookNow(true);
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

  const onPick = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) return setError(t("students.photo.notImage"));
    setCompressing(true);
    setError(null);
    try {
      const out = await compressStudentPhoto(file);
      setPicked(out);
      setPreview(URL.createObjectURL(out.photo));
    } catch {
      setError(t("students.photo.compressFailed"));
    } finally {
      setCompressing(false);
    }
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const invalid = validateStudent(form);
    if (invalid) return setError(t(`students.invalid.${invalid}`));
    const supabase = getSupabase();
    if (!supabase) return setError(t("setup.err.FAILED"));
    setBusy(true);
    try {
      setError(null);
      const payload = studentPayload(form);
      let studentId = student?.id ?? null;
      if (student) {
        const { error: err } = await supabase
          .from("students")
          .update({ ...payload, status })
          .eq("id", student.id);
        if (err) {
          setBusy(false);
          return setError(t(`setup.err.${setupErrorCode(err)}`));
        }
      } else {
        const { data, error: err } = await supabase
          .from("students")
          .insert({ ...payload, branch_id: branchId })
          .select("id")
          .single();
        if (err || !data) {
          setBusy(false);
          return setError(t(`setup.err.${setupErrorCode(err)}`));
        }
        studentId = (data as { id: string }).id;
      }
      let photoFailed = false;
      if (picked && studentId) {
        try {
          await uploadStudentPhoto(studentId, picked);
        } catch (err) {
          photoFailed = true;
          toast.error(t(`students.photoErr.${photoErrorCode(err)}`));
        }
      }
      setBusy(false);
      if (!photoFailed) toast.success(student ? t("students.updated") : t("students.added"));
      else toast(student ? t("students.updated") : t("students.added"));
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["students", branchId] }),
        queryClient.invalidateQueries({ queryKey: ["student-photos"] }),
      ]);
      if (!student && studentId && onCreated) {
        const { data: fresh } = await supabase
          .from("students")
          .select("id, name, phone, thumb_path, photo_path")
          .eq("id", studentId)
          .maybeSingle();
        onCreated(
          (fresh as StudentLite | null) ?? {
            id: studentId,
            name: payload.name,
            phone: payload.phone,
          },
          offerBooking ? bookNow : true,
        );
        return;
      }
      onOpenChange(false);
    } catch (err) {
      showSaveError(err, () => void onSubmit(e));
    } finally {
      setBusy(false);
    }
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
          <div className="flex items-center gap-4">
            <div className="relative">
              <StudentAvatar
                name={form.name}
                url={preview ?? current.data?.[student?.id ?? ""]}
                className="size-20 text-xl"
              />
              {compressing && (
                <span className="bg-background/70 absolute inset-0 flex items-center justify-center rounded-full">
                  <Loader2 className="size-5 animate-spin" strokeWidth={1.75} aria-hidden />
                </span>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                className="min-h-11 rounded-full"
                disabled={compressing || busy}
                onClick={() => cameraRef.current?.click()}
              >
                <Camera strokeWidth={1.75} aria-hidden />
                {t("students.photo.camera")}
              </Button>
              <Button
                type="button"
                variant="outline"
                className="min-h-11 rounded-full"
                disabled={compressing || busy}
                onClick={() => galleryRef.current?.click()}
              >
                <ImagePlus strokeWidth={1.75} aria-hidden />
                {t("students.photo.gallery")}
              </Button>
              {picked && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-11 rounded-full"
                  aria-label={t("students.photo.clear")}
                  onClick={() => {
                    setPicked(null);
                    setPreview(null);
                  }}
                >
                  <X strokeWidth={1.75} aria-hidden />
                </Button>
              )}
            </div>
            <input
              ref={cameraRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={onPick}
            />
            <input
              ref={galleryRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={onPick}
            />
          </div>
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
          {!student && offerBooking && (
            <label className="bg-primary/5 flex min-h-12 items-center gap-3 rounded-xl px-3 text-sm font-medium">
              <input
                type="checkbox"
                className="accent-primary size-5"
                checked={bookNow}
                onChange={(e) => setBookNow(e.target.checked)}
              />
              {t("admit.bookNow")}
            </label>
          )}
          {error && (
            <p className="text-destructive text-sm" role="alert">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button
              type="submit"
              className="min-h-11 rounded-full px-6"
              disabled={busy || compressing}
            >
              {busy && <Loader2 className="animate-spin" aria-hidden />}
              {!student && offerBooking && bookNow ? t("admit.saveNext") : t("students.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
