"use client";

import { useState } from "react";
import { AddButton } from "@/components/autosave";
import { ActionForm, SubmitButton } from "@/components/form";
import { Card, Field, Input } from "@/components/ui";
import { createLeague } from "./actions";

/** "Create new league" button that reveals the form. */
export function CreateLeague() {
  const [open, setOpen] = useState(false);

  if (!open) return <AddButton onClick={() => setOpen(true)}>Create new league</AddButton>;

  return (
    <Card title="Create new league">
      <ActionForm action={createLeague}>
        <Field label="League name">
          <Input name="name" placeholder="Tuesday Night Volleyball" required autoFocus />
        </Field>
        <Field label="URL" hint="Short and unique, e.g. tnv. Your league page will live at /tnv">
          <Input name="slug" placeholder="tnv" pattern="[a-z0-9]+(-[a-z0-9]+)*" />
        </Field>
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded-lg px-4 py-2 text-sm text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
          >
            Cancel
          </button>
          <SubmitButton>Create league</SubmitButton>
        </div>
      </ActionForm>
    </Card>
  );
}
