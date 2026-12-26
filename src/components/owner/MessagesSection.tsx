import { useEffect, useRef, useState } from "react";
import { Loader2, MessageCircle, Pencil, Plus, RotateCcw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { BranchRow } from "@/lib/branch-context";
import {
  CUSTOM_TYPES_MAX,
  LATE_FEE_MAX,
  MESSAGE_KEYS,
  SETTING_TEXT_MAX,
  TEMPLATE_MAX,
  newTypeId,
  readCustomTypes,
  readMessageSettings,
  readTemplates,
  writeCustomTypes,
  writeMessageSettings,
  writeTemplates,
  type CustomMessageType,
  type LateFeeMode,
  type MessageKey,
} from "@/lib/message-templates";
import { useDefaultMessages, useSaveMessageData } from "@/lib/use-messages";
import { cn } from "@/lib/utils";
import { CustomTypeDialog, PlaceholderChips } from "./MessageTemplateParts";

type Details = { lateFee: string; lateFeeMode: LateFeeMode; contact: string; timing: string };

/**
 * Branch settings → WhatsApp messages: message details (late fee, contact, timing),
 * the library's own text for each message, and the owner's own message types.
 */
export function MessagesSection({ branch, canEdit }: { branch: BranchRow; canEdit: boolean }) {
  const { t } = useTranslation();
  const defaults = useDefaultMessages();
  const saveData = useSaveMessageData();
  const [form, setForm] = useState<Record<MessageKey, string>>(defaults);
  const [details, setDetails] = useState<Details>({
    lateFee: "",
    lateFeeMode: "once",
    contact: "",
    timing: "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [focused, setFocused] = useState<MessageKey>("fee");
  const [editing, setEditing] = useState<CustomMessageType | "new" | null>(null);
  const focusedRef = useRef<HTMLTextAreaElement | null>(null);
  const types = readCustomTypes(branch.seat_colors);

  useEffect(() => {
    const saved = readTemplates(branch.seat_colors);
    setForm(
      Object.fromEntries(MESSAGE_KEYS.map((k) => [k, saved[k] ?? defaults[k]])) as Record<
        MessageKey,
        string
      >,
    );
    const s = readMessageSettings(branch.seat_colors);
    setDetails({
      lateFee: s.lateFee ? String(s.lateFee) : "",
      lateFeeMode: s.lateFeeMode,
      contact: s.contact,
      timing: s.timing,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [branch.id, branch.seat_colors]);

  const lateFeeNum = details.lateFee.trim() === "" ? 0 : Number(details.lateFee);
  const lateFeeBad = !Number.isFinite(lateFeeNum) || lateFeeNum < 0 || lateFeeNum > LATE_FEE_MAX;

  const save = async () => {
    if (lateFeeBad) return setError(t("msgSettings.lateFeeBad"));
    setBusy(true);
    setError(null);
    // Same as the app's text → keep empty, so it follows the language the owner picks.
    const custom = Object.fromEntries(
      MESSAGE_KEYS.map((k) => [k, form[k].trim() === defaults[k].trim() ? "" : form[k]]),
    );
    const err = await saveData(branch.id, (cur) =>
      writeMessageSettings(writeTemplates(cur, custom), {
        lateFee: Math.round(lateFeeNum),
        lateFeeMode: details.lateFeeMode,
        contact: details.contact,
        timing: details.timing,
      }),
    );
    setBusy(false);
    if (err) return setError(t(err));
    toast(t("x27.msg.saved"));
  };

  const saveType = async (v: { name: string; text: string }) => {
    const id = editing && editing !== "new" ? editing.id : newTypeId();
    const err = await saveData(branch.id, (cur) => {
      const list = readCustomTypes(cur);
      const i = list.findIndex((x) => x.id === id);
      if (i >= 0) list[i] = { id, ...v };
      else list.push({ id, ...v });
      return writeCustomTypes(cur, list);
    });
    if (!err) toast(t("msgTypes.saved"));
    return err;
  };

  const deleteType = async () => {
    if (!editing || editing === "new") return null;
    const id = editing.id;
    const err = await saveData(branch.id, (cur) =>
      writeCustomTypes(
        cur,
        readCustomTypes(cur).filter((x) => x.id !== id),
      ),
    );
    if (!err) toast(t("msgTypes.deleted"));
    return err;
  };

  const setD = (k: keyof Details) => (v: string) => setDetails((d) => ({ ...d, [k]: v }));

  return (
    <section className="grid gap-4 border-t pt-4" aria-labelledby="wa-msg-title">
      <div>
        <h3 id="wa-msg-title" className="flex items-center gap-2 font-semibold">
          <MessageCircle className="size-4 text-[#128C4A]" strokeWidth={1.75} aria-hidden />
          {t("x27.msg.title")}
        </h3>
        <p className="text-muted-foreground mt-1 text-xs break-words">{t("x27.msg.help")}</p>
      </div>

      {/* Message details: filled into every message where the owner uses them. */}
      <div className="bg-muted/50 grid gap-3 rounded-xl p-3">
        <div>
          <p className="text-sm font-semibold">{t("msgSettings.title")}</p>
          <p className="text-muted-foreground text-xs break-words">{t("msgSettings.help")}</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <label htmlFor="ms-late" className="text-sm font-medium">
              {t("msgSettings.lateFee")}
            </label>
            <Input
              id="ms-late"
              inputMode="numeric"
              disabled={!canEdit}
              value={details.lateFee}
              onChange={(e) => setD("lateFee")(e.target.value.replace(/[^\d]/g, ""))}
              placeholder="0"
              aria-invalid={lateFeeBad}
              className="min-h-11 rounded-xl"
            />
          </div>
          <div className="grid gap-1.5">
            <span id="ms-mode" className="text-sm font-medium">
              {t("msgSettings.lateFeeMode")}
            </span>
            <div role="radiogroup" aria-labelledby="ms-mode" className="grid grid-cols-2 gap-2">
              {(["once", "day"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={details.lateFeeMode === m}
                  disabled={!canEdit}
                  onClick={() => setDetails((d) => ({ ...d, lateFeeMode: m }))}
                  className={cn(
                    "min-h-11 rounded-xl border px-2 text-sm font-medium",
                    details.lateFeeMode === m
                      ? "border-primary bg-primary/10"
                      : "border-border hover:bg-muted",
                  )}
                >
                  {t(`msgSettings.mode.${m}`)}
                </button>
              ))}
            </div>
          </div>
          <div className="grid gap-1.5">
            <label htmlFor="ms-contact" className="text-sm font-medium">
              {t("msgSettings.contact")}
            </label>
            <Input
              id="ms-contact"
              inputMode="tel"
              disabled={!canEdit}
              value={details.contact}
              maxLength={SETTING_TEXT_MAX}
              onChange={(e) => setD("contact")(e.target.value)}
              className="min-h-11 rounded-xl"
            />
          </div>
          <div className="grid gap-1.5">
            <label htmlFor="ms-timing" className="text-sm font-medium">
              {t("msgSettings.timing")}
            </label>
            <Input
              id="ms-timing"
              disabled={!canEdit}
              value={details.timing}
              maxLength={SETTING_TEXT_MAX}
              onChange={(e) => setD("timing")(e.target.value)}
              placeholder={t("msgSettings.timingPlaceholder")}
              className="min-h-11 rounded-xl"
            />
          </div>
        </div>
        <p className="text-muted-foreground text-xs break-words">{t("msgSettings.fromBranch")}</p>
      </div>

      {/* Saved text per message type. */}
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
            onFocus={(e) => {
              setFocused(k);
              focusedRef.current = e.currentTarget;
            }}
            onChange={(e) => setForm((f) => ({ ...f, [k]: e.target.value }))}
            className="rounded-xl text-sm"
          />
          {canEdit && focused === k && (
            <PlaceholderChips
              textareaRef={focusedRef}
              value={form[k]}
              onChange={(v) => setForm((f) => ({ ...f, [k]: v }))}
            />
          )}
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

      {/* Owner's own message types. */}
      <div className="grid gap-2 border-t pt-4">
        <div>
          <p className="text-sm font-semibold">{t("msgTypes.title")}</p>
          <p className="text-muted-foreground text-xs break-words">{t("msgTypes.help")}</p>
        </div>
        {types.length === 0 ? (
          <p className="text-muted-foreground text-sm">{t("msgTypes.none")}</p>
        ) : (
          <ul className="grid gap-2">
            {types.map((ty) => (
              <li key={ty.id} className="bg-muted flex items-start gap-3 rounded-xl p-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{ty.name}</p>
                  <p className="text-muted-foreground line-clamp-2 text-xs break-words whitespace-pre-line">
                    {ty.text}
                  </p>
                </div>
                {canEdit && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => setEditing(ty)}
                    aria-label={t("msgTypes.editNamed", { name: ty.name })}
                    className="size-10 shrink-0 rounded-full"
                  >
                    <Pencil className="size-4" aria-hidden />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
        {canEdit && types.length < CUSTOM_TYPES_MAX && (
          <Button
            type="button"
            variant="outline"
            onClick={() => setEditing("new")}
            className="min-h-11 rounded-full"
          >
            <Plus className="size-4" aria-hidden />
            {t("msgTypes.add")}
          </Button>
        )}
        {types.length >= CUSTOM_TYPES_MAX && (
          <p className="text-muted-foreground text-xs">
            {t("msgTypes.max", { count: CUSTOM_TYPES_MAX })}
          </p>
        )}
      </div>

      <CustomTypeDialog
        open={editing !== null}
        initial={editing === "new" ? null : editing}
        onClose={() => setEditing(null)}
        onSave={saveType}
        onDelete={deleteType}
      />
    </section>
  );
}
