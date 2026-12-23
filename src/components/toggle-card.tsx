"use client";

import { useState, type ReactNode } from "react";
import { Card, Switch } from "./ui";

/** A settings card with an on/off switch by its title. Off folds it away; what's inside is kept, and still saved with the form. */
export function ToggleCard({
  title,
  hint,
  name,
  defaultOn,
  disabled,
  children,
}: {
  title: string;
  hint: string;
  name: string;
  defaultOn: boolean;
  disabled?: boolean;
  children: ReactNode;
}) {
  const [on, setOn] = useState(defaultOn);
  return (
    <Card>
      <div>
        <Switch
          name={name}
          label={
            <span role="heading" aria-level={2} className="text-lg font-semibold">
              {title}
            </span>
          }
          hint={hint}
          checked={on}
          onChange={(e) => setOn(e.target.checked)}
          disabled={disabled}
        />
        {/* A disabled box isn't submitted: keep what's saved */}
        {disabled && on && <input type="hidden" name={name} value="on" />}
        <div hidden={!on} className="mt-4 space-y-4">
          {children}
        </div>
      </div>
    </Card>
  );
}
