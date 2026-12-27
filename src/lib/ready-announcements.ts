/** 27 Dec: 15 ready announcement messages (text in locales bnr.ready.m.<key>) with a banner. */
export const READY_ANNOUNCEMENTS = [
  {
    key: "newFeature",
    banner: "t=confetti;c=night;s=rocket;k=new",
  },
  {
    key: "maintenance",
    banner: "t=pinned;c=flame;s=clock;k=important",
  },
  {
    key: "planOffer",
    banner: "t=seal;c=rose;s=gift;k=offer",
  },
  {
    key: "renewReminder",
    banner: "t=sticky;c=sun;s=bell;k=reminder",
  },
  {
    key: "festival",
    banner: "t=tape;c=sun;s=diya;k=holiday",
  },
  {
    key: "priceChange",
    banner: "t=pins;c=ocean;s=none;k=important",
  },
  {
    key: "supportHours",
    banner: "t=pill;c=mint;s=none;k=update",
  },
  {
    key: "tip",
    banner: "t=notebook;c=ocean;s=star;k=update",
  },
  {
    key: "referral",
    banner: "t=ribbon;c=sun;s=gift;k=offer",
  },
  {
    key: "backup",
    banner: "t=cork;c=forest;s=books;k=reminder",
  },
  {
    key: "holidaySupport",
    banner: "t=waves;c=flame;s=none;k=holiday",
  },
  {
    key: "feedback",
    banner: "t=quote;c=sun;s=heart;k=none",
  },
  {
    key: "tutorial",
    banner: "t=squiggle;c=sun;s=rocket;k=new",
  },
  {
    key: "security",
    banner: "t=paper;c=forest;s=bell;k=important",
  },
  {
    key: "thanks",
    banner: "t=origami;c=rose;s=trophy;k=congrats",
  },
] as const;
export type ReadyKey = (typeof READY_ANNOUNCEMENTS)[number]["key"];
