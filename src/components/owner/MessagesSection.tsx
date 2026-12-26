import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, MessageCircle, RotateCcw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { BranchRow } from "@/lib/branch-context";
import {
  MESSAGE_KEYS,
  TEMPLATE_MAX,
  readTemplates,
  writeTemplates,
  type MessageKey,
} from "@/lib/message-templates";
import { setupErrorCode } from "@/lib/seat-helpers";
import { getSupabase } from "@/lib/supabase";
import { useDefaultMessages } from "@/lib/use-messages";

/** Branch settings → the library's own WhatsApp texts (fee, renewal, welcome, rules). */
export function MessagesSection({ branch, canEdit }: { branch: BranchRow; canEdit: boolean }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const defaults = useDefaultMessages();
  const [form, setForm] = useState<Record<MessageKey, string>>(defaults);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const saved = readTemplates(branch.seat_colors);
    setForm(
      Object.fromEntries(MESSAGE_KEYS.map((k) => [k, saved[k] ?? defaults[k]])) as Record<
        MessageKey,
        string
      >,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [branch.id, branch.seat_colors]);

  const save = async () => {
    const supabase = getSupabase();
    if (!supabase) return setError(t("auth.notConfigured"));
    setBusy(true);
    setError(null);
    // Same as the app's text → keep empty, so it follows the language the owner picks.
    const custom = Object.fromEntries(
      MESSAGE_KEYS.map((k) => [k, form[k].trim() === defaults[k].trim() ? "" : form[k]]),
    );
    const { error: err } = await supabase
      .from("branches")
      .update({ seat_colors: writeTemplates(branch.seat_colors, custom) })
      .eq("id", branch.id);
    setBusy(false);
    if (err) return setError(t(`setup.err.${setupErrorCode(err)}`));
    await queryClient.invalidateQueries({ queryKey: ["branches"] });
    toast(t("x27.msg.saved"));
  };

  return (
    <section className="grid gap-3 border-t pt-4" aria-labelledby="wa-msg-title">
      <h3 id="wa-msg-title" className="flex items-center gap-2 font-semibold">
        <MessageCircle className="size-4 text-[#128C4A]" strokeWidth={1.75} aria-hidden />
        {t("x27.msg.title")}
      </h3>
      <p className="text-muted-foreground -mt-1 text-xs break-words">{t("x27.msg.help")}</p>
      {MESSAGE_KEYS.map((k) => (
        <div key={k} className="grid gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor={`wa-${k}`} className="text-sm font-medium">
              {t(`x27.msg.${k}`)}
            </label>
            {canEdit && form[k].trim() !== defaults[k].trim() && (
              <button
                type="button"
                onClick={() => setForm((f) => ({ ...f, [k]: defaults[k] }))}
                className="text-primary flex min-h-9 items-center gap-1 text-xs font-semibold"
              >
                <RotateCcw className="size-3.5" aria-hidden />
                {t("x27.msg.reset")}
              </button>
            )}
          </div>
          <Textarea
            id={`wa-${k}`}
            rows={5}
            maxLength={TEMPLATE_MAX}
            disabled={!canEdit}
            value={form[k]}
            onChange={(e) => setForm((f) => ({ ...f, [k]: e.target.value }))}
            className="rounded-xl text-sm"
          />
        </div>
      ))}
      {error && (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      )}
      {canEdit && (
        <Button type="button" onClick={save} disabled={busy} className="min-h-11 rounded-full">
          {busy && <Loader2 className="animate-spin" strokeWidth={1.75} aria-hidden />}
          {t("setup.save")}
        </Button>
      )}
    </section>
  );
}
