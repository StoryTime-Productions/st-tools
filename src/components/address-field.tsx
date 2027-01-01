"use client";

import { useEffect, useRef, useState, type ComponentProps, type RefObject } from "react";
import { MapPin } from "lucide-react";
import { suggestAddressesAction } from "@/app/actions/profile";
import { Command, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import type { GeocodedAddress } from "@/lib/tomtom";

/** A text field that offers real addresses as it is typed; free text is still allowed. */
export function AddressField({
  label,
  value,
  onChange,
  inputRef: givenRef,
  showLabel = false,
  mustResolve = false,
  ...inputProps
}: {
  label: string;
  value: string;
  /** `picked` is the chosen suggestion, or null for typed text. */
  onChange: (value: string, picked: GeocodedAddress | null) => void;
  inputRef?: RefObject<HTMLInputElement | null>;
  /** Draws the label; callers with their own leave it off. */
  showLabel?: boolean;
  /** The form refuses anything that can't be put on the map, so say so. */
  mustResolve?: boolean;
} & Pick<ComponentProps<"input">, "name" | "aria-invalid" | "aria-describedby">) {
  // what to look up: only what the person typed, not a picked or saved address
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<GeocodedAddress[]>([]);
  const [noMatch, setNoMatch] = useState(false);
  const [highlighted, setHighlighted] = useState("");
  const ownRef = useRef<HTMLInputElement>(null);
  const inputRef = givenRef ?? ownRef;
  const listRef = useRef<HTMLDivElement>(null);
  const open = suggestions.length > 0;

  useEffect(() => {
    if (query.trim().length < 4) return;
    let stale = false;
    const timer = setTimeout(async () => {
      const matches = await suggestAddressesAction(query).catch(() => []);
      if (stale) return;
      setSuggestions(matches);
      setNoMatch(matches.length === 0);
    }, 300);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [query]);

  // cmdk always says its list is expanded and can leave the input pointing at a removed option;
  // a frame later its own updates are done and these stick
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const input = inputRef.current;
      if (!input) return;
      input.setAttribute("aria-expanded", String(open));
      const option = open ? listRef.current?.querySelector('[aria-selected="true"]') : null;
      if (option) input.setAttribute("aria-activedescendant", option.id);
      else input.removeAttribute("aria-activedescendant");
    });
    return () => cancelAnimationFrame(frame);
  }, [inputRef, open, highlighted, suggestions]);

  function close() {
    setQuery("");
    setSuggestions([]);
  }

  function type(next: string) {
    onChange(next, null);
    setQuery(next);
    setNoMatch(false);
    if (next.trim().length < 4) setSuggestions([]);
  }

  function pick(match: GeocodedAddress) {
    onChange(match.address, match);
    close();
  }

  return (
    <div className="space-y-1">
      {showLabel ? (
        <span aria-hidden="true" className="block text-xs leading-none font-medium">
          {label}
        </span>
      ) : null}
      <Command
        label={label}
        shouldFilter={false}
        vimBindings={false}
        value={highlighted}
        onValueChange={setHighlighted}
        className="border-input focus-within:border-ring focus-within:ring-ring/50 dark:bg-input/30 relative h-auto overflow-visible border bg-transparent focus-within:ring-[3px]"
      >
        <div className="[&>[data-slot=command-input-wrapper]]:border-b-0 max-md:[&>[data-slot=command-input-wrapper]]:h-11">
          <CommandInput
            ref={inputRef}
            {...inputProps}
            value={value}
            onValueChange={type}
            onBlur={() => {
              close();
              setNoMatch(false);
            }}
            className="text-base md:text-sm"
            onKeyDown={(event) => {
              // Home and End belong to the text cursor, not the list
              if (event.key === "Home" || event.key === "End") event.stopPropagation();
              if (event.key === "Escape" && open) {
                // closes the list only, not the form around it
                event.preventDefault();
                close();
              }
              // cmdk swallows Enter; with no list open it should save, as a form field does
              if (event.key === "Enter" && !open) event.currentTarget.form?.requestSubmit();
            }}
            placeholder="123 King St W, Toronto"
          />
        </div>
        {/* floats, so closing it never moves the Save button from under the pointer;
              preventDefault keeps focus in the input while a suggestion is clicked */}
        <CommandList
          ref={listRef}
          hidden={!open}
          onMouseDown={(event) => event.preventDefault()}
          className="bg-popover absolute inset-x-0 top-full z-20 mt-1 rounded-md border shadow-md"
        >
          {suggestions.map((match) => (
            <CommandItem
              key={match.address}
              value={match.address}
              onSelect={() => pick(match)}
              className="min-h-11"
            >
              <MapPin aria-hidden="true" />
              {match.address}
            </CommandItem>
          ))}
        </CommandList>
      </Command>
      <p role="status" className={noMatch ? "text-muted-foreground text-xs" : "sr-only"}>
        {noMatch
          ? mustResolve
            ? "No matches. Add a street number or a place name."
            : "No matches. You can still save what you typed."
          : open
            ? `${suggestions.length} address suggestions`
            : ""}
      </p>
    </div>
  );
}
