/** Contact form topics (value is stored; label is shown). */
export const TOPICS = [
  { value: "problem", label: "Report a problem" },
  { value: "question", label: "Question about using RecGames" },
  { value: "league", label: "Help with my league or account" },
  { value: "billing", label: "Billing" },
  { value: "idea", label: "Feature idea" },
  { value: "privacy", label: "Privacy or data request" },
  { value: "other", label: "Something else" },
  // From the home page's Request access form (not offered on the Contact page)
  { value: "access", label: "League access request" },
] as const;

/** Topics the Contact page offers. */
export const CONTACT_TOPICS = TOPICS.filter((t) => t.value !== "access");

export type Topic = (typeof TOPICS)[number]["value"];

export const isTopic = (v: string): v is Topic => TOPICS.some((t) => t.value === v);
