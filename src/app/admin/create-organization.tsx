"use client";

import { useState } from "react";
import { AddButton } from "@/components/autosave";
import { NewOrganization } from "./new/new-organization";

/** "+ New organization" opens the create card right here. */
export function CreateOrganization() {
  const [open, setOpen] = useState(false);
  return open ? <NewOrganization onCancel={() => setOpen(false)} /> : <AddButton onClick={() => setOpen(true)}>New organization</AddButton>;
}
