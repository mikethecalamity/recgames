"use client";

import { useEffect, useId, useRef, useState } from "react";

/** The bits of Google's Places library this uses (loaded at runtime, so no package). */
interface Suggestion {
  placePrediction: {
    text: { toString(): string };
    mainText?: { toString(): string };
    toPlace(): { fetchFields(o: { fields: string[] }): Promise<unknown>; displayName?: string; formattedAddress?: string };
  } | null;
}
interface PlacesLibrary {
  AutocompleteSuggestion: {
    fetchAutocompleteSuggestions(r: { input: string; sessionToken: unknown }): Promise<{ suggestions: Suggestion[] }>;
  };
  AutocompleteSessionToken: new () => unknown;
}

const KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY;
let places: Promise<PlacesLibrary> | null = null;

/** Loads Google's Maps script once per page, then the Places library. */
function loadPlaces(): Promise<PlacesLibrary> {
  places ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(KEY!)}&loading=async&v=weekly&callback=__recgamesMaps`;
    s.async = true;
    (window as unknown as Record<string, () => void>).__recgamesMaps = () => resolve();
    s.onerror = () => reject(new Error("maps"));
    document.head.appendChild(s);
  }).then(() =>
    (window as unknown as { google: { maps: { importLibrary(n: string): Promise<PlacesLibrary> } } }).google.maps.importLibrary("places"),
  );
  places.catch(() => (places = null));
  return places;
}

/**
 * An address box with Google place and address suggestions (when NEXT_PUBLIC_GOOGLE_MAPS_KEY is set; a plain box otherwise).
 * Picking a suggestion calls onPick with the place's name and full address.
 */
export function AddressInput({
  value,
  onChange,
  onPick,
  className,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  onPick: (p: { name: string; address: string }) => void;
  className: string;
  placeholder: string;
}) {
  const [items, setItems] = useState<{ label: string; s: Suggestion }[]>([]);
  const [active, setActive] = useState(-1);
  const token = useRef<unknown>(null);
  const typed = useRef(false);
  const listId = useId();

  useEffect(() => {
    if (!KEY || !typed.current || value.trim().length < 3) return setItems([]);
    let stale = false;
    const t = setTimeout(async () => {
      try {
        const lib = await loadPlaces();
        token.current ??= new lib.AutocompleteSessionToken();
        const { suggestions } = await lib.AutocompleteSuggestion.fetchAutocompleteSuggestions({
          input: value,
          sessionToken: token.current,
        });
        if (!stale)
          setItems(
            suggestions
              .filter((s) => s.placePrediction)
              .slice(0, 5)
              .map((s) => ({ label: s.placePrediction!.text.toString(), s })),
          );
      } catch {
        if (!stale) setItems([]); // suggestions are a nicety: typing still works without them
      }
    }, 250);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [value]);

  async function pick(s: Suggestion) {
    setItems([]);
    typed.current = false;
    const p = s.placePrediction!;
    try {
      const place = p.toPlace();
      await place.fetchFields({ fields: ["displayName", "formattedAddress"] });
      token.current = null; // a pick ends Google's billing session
      onPick({ name: place.displayName ?? p.mainText?.toString() ?? "", address: place.formattedAddress ?? p.text.toString() });
    } catch {
      onPick({ name: p.mainText?.toString() ?? "", address: p.text.toString() });
    }
  }

  return (
    <div className="relative">
      <input
        value={value}
        onChange={(e) => {
          typed.current = true;
          setActive(-1);
          onChange(e.target.value);
        }}
        onKeyDown={(e) => {
          if (!items.length) return;
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => (a + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length);
          } else if (e.key === "Enter" && active >= 0) {
            e.preventDefault();
            void pick(items[active].s);
          } else if (e.key === "Escape") setItems([]);
        }}
        onBlur={() => setTimeout(() => setItems([]), 150)}
        placeholder={placeholder}
        aria-label="Address"
        role="combobox"
        aria-expanded={items.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        autoComplete="off"
        className={className}
      />
      {items.length > 0 && (
        <ul
          id={listId}
          role="listbox"
          className="absolute z-10 mt-1 w-full overflow-hidden rounded-lg border border-neutral-200 bg-white shadow-lg dark:border-neutral-700 dark:bg-neutral-900"
        >
          {items.map((it, i) => (
            <li key={it.label} role="option" aria-selected={i === active}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => void pick(it.s)}
                className={`block w-full px-3 py-2 text-left text-sm hover:bg-neutral-100 dark:hover:bg-neutral-800 ${i === active ? "bg-neutral-100 dark:bg-neutral-800" : ""}`}
              >
                {it.label}
              </button>
            </li>
          ))}
          <li className="px-3 py-1 text-right text-[10px] text-neutral-400">Powered by Google</li>
        </ul>
      )}
    </div>
  );
}
