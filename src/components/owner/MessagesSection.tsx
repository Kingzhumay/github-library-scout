import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Loader2,
  MessageCircle,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { BranchRow } from "@/lib/branch-context";
import { useLibraryName } from "@/lib/booking-queries";
import { LANGUAGES } from "@/lib/i18n";
import {
  CUSTOM_TYPES_MAX,
  EXTRAS_MAX,
  EXTRA_LABEL_MAX,
  RULES_MAX,
  extraKey,
  fillTemplate,
  unknownPlaceholders,
  LATE_FEE_MAX,
  LIBRARY_NAME_MAX,
  MESSAGE_KEYS,
  MSG_LANGS,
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
  type MsgLang,
} from "@/lib/message-templates";
import {
  appMsgLang,
  libraryVars,
  useDefaultMessages,
  useSaveMessageData,
} from "@/lib/use-messages";
import { cn } from "@/lib/utils";
import { CustomTypeDialog, PlaceholderChips } from "./MessageTemplateParts";
import { showSaveError } from "@/lib/save-guard";

type Extra = { id: string; label: string; value: string };
type Details = {
  lateFee: string;
  lateFeeMode: LateFeeMode;
  contact: string;
  timing: string;
  libraryName: string;
  upi: string;
  address: string;
  wifi: string;
  rules: string;
  extras: Extra[];
};
const EMPTY_DETAILS: Details = {
  lateFee: "",
  lateFeeMode: "once",
  contact: "",
  timing: "",
  libraryName: "",
  upi: "",
  address: "",
  wifi: "",
  rules: "",
  extras: [],
};
let extraSeq = 0;
const extraId = () => `x${++extraSeq}`;
type Forms = Record<MsgLang, Record<MessageKey, string>>;

/**
 * Branch settings → WhatsApp messages: message details (late fee, contact, timing),
 * the library's own text for each message, and the owner's own message types.
 */
export function MessagesSection({ branch, canEdit }: { branch: BranchRow; canEdit: boolean }) {
  const { t, i18n } = useTranslation();
  const orgName = useLibraryName(branch.org_id).data || branch.name;
  const allDefaults: Record<MsgLang, Record<MessageKey, string>> = {
    en: useDefaultMessages("en"),
    hi: useDefaultMessages("hi"),
    hinglish: useDefaultMessages("hinglish"),
  };
  const saveData = useSaveMessageData();
  const [lang, setLang] = useState<MsgLang>(appMsgLang(i18n.language));
  const [forms, setForms] = useState<Forms>(allDefaults);
  const defaults = allDefaults[lang];
  const form = forms[lang];
  const setForm = (fn: (f: Record<MessageKey, string>) => Record<MessageKey, string>) =>
    setForms((all) => ({ ...all, [lang]: fn(all[lang]) }));
  const [details, setDetails] = useState<Details>(EMPTY_DETAILS);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [focused, setFocused] = useState<MessageKey>("fee");
  const [editing, setEditing] = useState<CustomMessageType | "new" | null>(null);
  const focusedRef = useRef<HTMLTextAreaElement | null>(null);
  const types = readCustomTypes(branch.seat_colors);

  useEffect(() => {
    setForms(
      Object.fromEntries(
        MSG_LANGS.map((l) => {
          const saved = readTemplates(branch.seat_colors, l);
          return [
            l,
            Object.fromEntries(MESSAGE_KEYS.map((k) => [k, saved[k] ?? allDefaults[l][k]])),
          ];
        }),
      ) as Forms,
    );
    const s = readMessageSettings(branch.seat_colors);
    if (s.lang) setLang(s.lang);
    setDetails({
      lateFee: s.lateFee ? String(s.lateFee) : "",
      lateFeeMode: s.lateFeeMode,
      contact: s.contact,
      timing: s.timing,
      libraryName: s.libraryName,
      upi: s.upi,
      address: s.address,
      wifi: s.wifi,
      rules: s.rules,
      extras: s.extras.map((x) => ({ id: extraId(), label: x.label, value: x.value })),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [branch.id, branch.seat_colors]);

  const lateFeeNum = details.lateFee.trim() === "" ? 0 : Number(details.lateFee);
  const lateFeeBad = !Number.isFinite(lateFeeNum) || lateFeeNum < 0 || lateFeeNum > LATE_FEE_MAX;

  const extrasOut = details.extras
    .filter((x) => x.label.trim())
    .map((x) => ({ key: extraKey(x.label), label: x.label.trim(), value: x.value }));
  const extraKeys = extrasOut.map((x) => x.key);
  const badExtra = details.extras.some((x) => x.label.trim() && !extraKey(x.label));
  const dupExtra = new Set(extraKeys).size !== extraKeys.length;
  const settingsNow = {
    lateFee: lateFeeBad ? 0 : Math.round(lateFeeNum),
    lateFeeMode: details.lateFeeMode,
    contact: details.contact,
    timing: details.timing,
    libraryName: details.libraryName,
    upi: details.upi,
    address: details.address,
    wifi: details.wifi,
    rules: details.rules,
    extras: extrasOut,
    lang,
  };
  // What the messages below will say with the details as typed now (before saving).
  const liveVars = libraryVars(
    { ...branch, seat_colors: writeMessageSettings(branch.seat_colors, settingsNow) },
    orgName,
  );
  const sample = {
    name: t("msgPreview.sampleName"),
    mobile: "9876543210",
    seat: "12",
    start: "1 Jan 2027",
    date: "31 Jan 2027",
    days_left: "3",
    amount: "₹800",
    fee: "₹800",
    due: "₹800",
    late_days: "2",
    late_fee: settingsNow.lateFee ? `₹${settingsNow.lateFee}` : "",
    total: settingsNow.lateFee ? `₹${800 + settingsNow.lateFee}` : "",
  };
  const branchValue = libraryVars({ ...branch, seat_colors: {} }, orgName);

  const save = async () => {
    if (lateFeeBad) return setError(t("msgSettings.lateFeeBad"));
    if (badExtra || dupExtra) return setError(t("msgSettings.extraBad"));
    setBusy(true);
    try {
      setError(null);
      // Same as the app's text → keep empty, so a later app update of that text still applies.
      const err = await saveData(branch.id, (cur) => {
        let next = cur;
        for (const l of MSG_LANGS) {
          const custom = Object.fromEntries(
            MESSAGE_KEYS.map((k) => [
              k,
              forms[l][k].trim() === allDefaults[l][k].trim() ? "" : forms[l][k],
            ]),
          );
          next = writeTemplates(next, custom, l);
        }
        return writeMessageSettings(next, settingsNow);
      });
      setBusy(false);
      if (err) return setError(t(err));
      toast(t("x27.msg.saved"));
    } catch (err) {
      showSaveError(err, () => void save());
    } finally {
      setBusy(false);
    }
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

  const setD = (k: Exclude<keyof Details, "extras" | "lateFeeMode">) => (v: string) =>
    setDetails((d) => ({ ...d, [k]: v }));
  const setExtra = (i: number, patch: Partial<Extra>) =>
    setDetails((d) => ({
      ...d,
      extras: d.extras.map((x, j) => (j === i ? { ...x, ...patch } : x)),
    }));

  return (
    <section className="grid gap-4 border-t pt-4" aria-labelledby="wa-msg-title">
      <div>
        <h3 id="wa-msg-title" className="flex items-center gap-2 font-semibold">
          <MessageCircle className="size-4 text-[#128C4A]" strokeWidth={1.75} aria-hidden />
          {t("x27.msg.title")}
        </h3>
        <p className="text-muted-foreground mt-1 text-xs break-words">{t("x27.msg.help")}</p>
      </div>

      {/* Message details: typed once, filled into every message where its {word} is. */}
      <div className="bg-muted/50 grid gap-3 rounded-xl p-3">
        <div>
          <p className="text-sm font-semibold">{t("msgSettings.title")}</p>
          <p className="text-muted-foreground text-xs break-words">{t("msgSettings.help")}</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <DetailField
            id="ms-libname"
            label={t("msgSettings.libraryName")}
            token="library"
            value={details.libraryName}
            onChange={setD("libraryName")}
            placeholder={orgName}
            maxLength={LIBRARY_NAME_MAX}
            disabled={!canEdit}
            hint={t("msgSettings.emptyUses", { value: orgName })}
          />
          <DetailField
            id="ms-upi"
            label={t("msgSettings.upi")}
            token="upi"
            value={details.upi}
            onChange={setD("upi")}
            placeholder={branchValue.upi || "library@upi"}
            maxLength={SETTING_TEXT_MAX}
            disabled={!canEdit}
            hint={
              branchValue.upi
                ? t("msgSettings.emptyUses", { value: branchValue.upi })
                : t("msgSettings.upiHelp")
            }
          />
          <DetailField
            id="ms-contact"
            label={t("msgSettings.contact")}
            token="contact"
            inputMode="tel"
            value={details.contact}
            onChange={setD("contact")}
            maxLength={SETTING_TEXT_MAX}
            disabled={!canEdit}
          />
          <DetailField
            id="ms-timing"
            label={t("msgSettings.timing")}
            token="timing"
            value={details.timing}
            onChange={setD("timing")}
            placeholder={t("msgSettings.timingPlaceholder")}
            maxLength={SETTING_TEXT_MAX}
            disabled={!canEdit}
          />
          <DetailField
            id="ms-address"
            label={t("msgSettings.address")}
            token="address"
            value={details.address}
            onChange={setD("address")}
            placeholder={branchValue.address || t("msgSettings.addressPlaceholder")}
            maxLength={200}
            disabled={!canEdit}
            hint={
              branchValue.address
                ? t("msgSettings.emptyUses", { value: branchValue.address })
                : undefined
            }
          />
          <DetailField
            id="ms-wifi"
            label={t("msgSettings.wifi")}
            token="wifi"
            value={details.wifi}
            onChange={setD("wifi")}
            placeholder={branchValue.wifi || t("msgSettings.wifiPlaceholder")}
            maxLength={SETTING_TEXT_MAX}
            disabled={!canEdit}
            hint={
              branchValue.wifi ? t("msgSettings.emptyUses", { value: branchValue.wifi }) : undefined
            }
          />
        </div>
        <div className="grid gap-1.5">
          <TokenLabel htmlFor="ms-rules" label={t("msgSettings.rules")} token="rules" />
          <Textarea
            id="ms-rules"
            rows={3}
            disabled={!canEdit}
            value={details.rules}
            maxLength={RULES_MAX}
            onChange={(e) => setD("rules")(e.target.value)}
            placeholder={branchValue.rules || t("msgSettings.rulesPlaceholder")}
            className="rounded-xl text-sm"
          />
          {branchValue.rules && !details.rules && (
            <p className="text-muted-foreground text-xs">{t("msgSettings.rulesFromBranch")}</p>
          )}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <TokenLabel htmlFor="ms-late" label={t("msgSettings.lateFee")} token="late_fee" />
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
        </div>

        {/* Library's own extra details, e.g. Locker fee → {locker_fee_2}. */}
        <div className="grid gap-2 border-t pt-3">
          <div>
            <p className="text-sm font-semibold">{t("msgSettings.extrasTitle")}</p>
            <p className="text-muted-foreground text-xs break-words">
              {t("msgSettings.extrasHelp")}
            </p>
          </div>
          {details.extras.map((x, i) => {
            const key = extraKey(x.label);
            const clash = !!key && extraKeys.filter((k) => k === key).length > 1;
            return (
              <div key={x.id} className="bg-background grid gap-2 rounded-xl border p-2.5">
                <div className="flex items-center gap-2">
                  <Input
                    aria-label={t("msgSettings.extraLabel")}
                    disabled={!canEdit}
                    value={x.label}
                    maxLength={EXTRA_LABEL_MAX}
                    placeholder={t("msgSettings.extraLabelPlaceholder")}
                    onChange={(e) => setExtra(i, { label: e.target.value })}
                    className="min-h-11 flex-1 rounded-xl"
                  />
                  {canEdit && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() =>
                        setDetails((d) => ({ ...d, extras: d.extras.filter((_, j) => j !== i) }))
                      }
                      aria-label={t("msgSettings.extraRemove", { name: x.label || "" })}
                      className="text-destructive size-11 shrink-0 rounded-full"
                    >
                      <Trash2 className="size-4" aria-hidden />
                    </Button>
                  )}
                </div>
                <Input
                  aria-label={t("msgSettings.extraValue")}
                  disabled={!canEdit}
                  value={x.value}
                  maxLength={SETTING_TEXT_MAX}
                  placeholder={t("msgSettings.extraValuePlaceholder")}
                  onChange={(e) => setExtra(i, { value: e.target.value })}
                  className="min-h-11 rounded-xl"
                />
                <p
                  className={cn(
                    "text-xs break-words",
                    clash || (x.label.trim() && !key)
                      ? "text-destructive"
                      : "text-muted-foreground",
                  )}
                >
                  {!x.label.trim()
                    ? t("msgSettings.extraNeedsName")
                    : !key
                      ? t("msgSettings.extraBadName")
                      : clash
                        ? t("msgSettings.extraClash")
                        : t("msgSettings.extraUse", { token: `{${key}}` })}
                </p>
              </div>
            );
          })}
          {canEdit && details.extras.length < EXTRAS_MAX && (
            <Button
              type="button"
              variant="outline"
              onClick={() =>
                setDetails((d) => ({
                  ...d,
                  extras: [...d.extras, { id: extraId(), label: "", value: "" }],
                }))
              }
              className="min-h-11 rounded-full"
            >
              <Plus className="size-4" aria-hidden />
              {t("msgSettings.extraAdd")}
            </Button>
          )}
        </div>
      </div>

      {/* Message language: each language keeps its own text. */}
      <div className="grid gap-1.5">
        <span id="ms-lang" className="text-sm font-semibold">
          {t("msgSettings.lang")}
        </span>
        <LangPicker value={lang} onChange={setLang} labelledBy="ms-lang" />
        <p className="text-muted-foreground text-xs break-words">{t("msgSettings.langHelp")}</p>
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
            lang={lang === "hinglish" ? "hi-Latn" : lang}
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
              extras={extrasOut}
              onChange={(v) => setForm((f) => ({ ...f, [k]: v }))}
            />
          )}
          <TemplateChecks text={form[k]} extraKeys={extraKeys} />
          <details className="bg-muted/40 rounded-xl px-3 py-2">
            <summary className="text-primary min-h-9 cursor-pointer content-center text-xs font-semibold">
              {t("msgPreview.show")}
            </summary>
            <p className="text-muted-foreground mt-1 text-[11px]">{t("msgPreview.help")}</p>
            <p
              lang={lang === "hinglish" ? "hi-Latn" : lang}
              className="bg-background mt-2 rounded-lg p-3 text-sm break-words whitespace-pre-line"
            >
              {fillTemplate(form[k], { ...liveVars, ...sample })}
            </p>
          </details>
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

/** English / हिन्दी / Hinglish switch for message text. */
export function LangPicker({
  value,
  onChange,
  labelledBy,
}: {
  value: MsgLang;
  onChange: (l: MsgLang) => void;
  labelledBy: string;
}) {
  return (
    <div role="radiogroup" aria-labelledby={labelledBy} className="grid grid-cols-3 gap-2">
      {LANGUAGES.map((l) => (
        <button
          key={l.code}
          type="button"
          role="radio"
          aria-checked={value === l.code}
          onClick={() => onChange(l.code)}
          className={cn(
            "min-h-11 rounded-xl border px-2 text-sm font-medium",
            value === l.code ? "border-primary bg-primary/10" : "border-border hover:bg-muted",
          )}
        >
          {l.label}
        </button>
      ))}
    </div>
  );
}

/** Label with the {word} that puts this detail in a message. */
function TokenLabel({ htmlFor, label, token }: { htmlFor: string; label: string; token: string }) {
  return (
    <label
      htmlFor={htmlFor}
      className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium"
    >
      {label}
      <code className="bg-primary/10 text-primary rounded-md px-1.5 py-0.5 text-[11px] font-semibold">
        {`{${token}}`}
      </code>
    </label>
  );
}

function DetailField({
  id,
  label,
  token,
  value,
  onChange,
  placeholder,
  maxLength,
  disabled,
  hint,
  inputMode,
}: {
  id: string;
  label: string;
  token: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  maxLength: number;
  disabled: boolean;
  hint?: string | undefined;
  inputMode?: "tel" | "text";
}) {
  return (
    <div className="grid content-start gap-1.5">
      <TokenLabel htmlFor={id} label={label} token={token} />
      <Input
        id={id}
        inputMode={inputMode}
        disabled={disabled}
        value={value}
        maxLength={maxLength}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="min-h-11 rounded-xl"
      />
      {hint && !value.trim() && <p className="text-muted-foreground text-xs break-words">{hint}</p>}
    </div>
  );
}

/** Warns about {words} the app can't fill, e.g. "{sucess library}" instead of {library}. */
export function TemplateChecks({ text, extraKeys }: { text: string; extraKeys: string[] }) {
  const { t } = useTranslation();
  const bad = unknownPlaceholders(text, extraKeys);
  if (bad.length === 0) return null;
  return (
    <p
      role="status"
      className="flex items-start gap-2 rounded-xl bg-amber-500/15 px-3 py-2 text-xs text-amber-800 dark:text-amber-300"
    >
      <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span className="break-words">{t("msgPreview.unknown", { words: bad.join(", ") })}</span>
    </p>
  );
}
