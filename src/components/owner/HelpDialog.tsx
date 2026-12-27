import {
  ArrowRightLeft,
  CalendarClock,
  Hourglass,
  Send,
  Sun,
  UserPlus,
  CircleOff,
  Eraser,
  HandCoins,
  LifeBuoy,
  ListPlus,
  MessageCircle,
  SlidersHorizontal,
  RotateCcw,
  Undo2,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { dialogClass } from "./BranchSettingsDialog";

/** One row per feature: icon, name, one short plain-language line. */
const ITEMS: { key: string; icon: LucideIcon }[] = [
  { key: "admission", icon: UserPlus },
  { key: "plans", icon: CalendarClock },
  { key: "fullDay", icon: Sun },
  { key: "paidTrial", icon: Hourglass },
  { key: "receipt", icon: Send },
  { key: "collectFee", icon: Wallet },
  { key: "moveSeat", icon: ArrowRightLeft },
  { key: "closeBooking", icon: CircleOff },
  { key: "planCompleted", icon: RotateCcw },
  { key: "discontinued", icon: HandCoins },
  { key: "incorrectEntry", icon: Eraser },
  { key: "refund", icon: Undo2 },
  { key: "removePayment", icon: Eraser },
  { key: "refundsReport", icon: LifeBuoy },
  { key: "waMessages", icon: MessageCircle },
  { key: "msgDetails", icon: SlidersHorizontal },
  { key: "msgTypes", icon: ListPlus },
  { key: "priceList", icon: CalendarClock },
  { key: "paySub", icon: Wallet },
];

/** Avatar menu → Help: what each button does, in a few words. */
export function HelpDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent closeLabel={t("libraries.close")} className={dialogClass}>
        <DialogHeader className="pr-6 text-left">
          <DialogTitle>{t("help.title")}</DialogTitle>
          <DialogDescription>{t("help.intro")}</DialogDescription>
        </DialogHeader>
        <ul className="grid gap-2">
          {ITEMS.map(({ key, icon: Icon }) => (
            <li key={key} className="bg-muted flex items-start gap-3 rounded-xl p-3">
              <Icon
                className="text-primary mt-0.5 size-5 shrink-0"
                strokeWidth={1.75}
                aria-hidden
              />
              <div className="min-w-0">
                <p className="text-sm font-semibold">{t(`help.items.${key}.title`)}</p>
                <p className="text-muted-foreground text-xs leading-snug">
                  {t(`help.items.${key}.text`)}
                </p>
              </div>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
