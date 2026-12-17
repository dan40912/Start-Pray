"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { getCountryPickerOptions, HOT_COUNTRY_OPTIONS } from "@/lib/countryFocus";

const countryList = [
  ...HOT_COUNTRY_OPTIONS,
  ...getCountryPickerOptions("").filter((country) => !HOT_COUNTRY_OPTIONS.includes(country)),
];

export default function PrayerCountryPicker({ country, onSelect, disabled }) {
  const id = useId();
  const rootRef = useRef(null);
  const buttonRef = useRef(null);
  const inputRef = useRef(null);
  const listRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(-1);
  const options = useMemo(() => query.trim() ? getCountryPickerOptions(query) : countryList, [query]);
  const activeCountry = options[activeIndex];
  const panelId = `${id}-panel`;
  const listId = `${id}-list`;
  const optionId = (iso) => `${listId}-${iso}`;

  useEffect(() => {
    if (!open) return;
    // Keep the mobile keyboard closed until the search field is tapped.
    if (window.matchMedia("(pointer: fine)").matches) inputRef.current?.focus({ preventScroll: true });
    const handleOutsidePress = (event) => {
      if (!rootRef.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", handleOutsidePress);
    return () => document.removeEventListener("pointerdown", handleOutsidePress);
  }, [open]);

  useEffect(() => {
    const list = listRef.current;
    const option = list?.children[activeIndex];
    if (!option) return;
    if (option.offsetTop < list.scrollTop) {
      list.scrollTop = option.offsetTop;
    } else if (option.offsetTop + option.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = option.offsetTop + option.offsetHeight - list.clientHeight;
    }
  }, [activeIndex, options]);

  const openPicker = () => {
    setQuery("");
    setActiveIndex(-1);
    setOpen(true);
  };

  const closePicker = () => {
    setOpen(false);
    buttonRef.current?.focus({ preventScroll: true });
  };

  const chooseCountry = (option) => {
    if (disabled || !option) return;
    if (option.iso !== country?.iso) onSelect(option);
    closePicker();
  };

  const handleSearchKey = (event) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter") {
      event.preventDefault();
      chooseCountry(activeCountry || options[0]);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!options.length) return;
      const direction = event.key === "ArrowDown" ? 1 : -1;
      setActiveIndex((index) => {
        if (index < 0) return direction > 0 ? 0 : options.length - 1;
        return (index + direction + options.length) % options.length;
      });
    }
  };

  return (
    <div
      className="prayer-country"
      ref={rootRef}
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (!open || event.key !== "Escape" || event.nativeEvent.isComposing) return;
        event.preventDefault();
        closePicker();
      }}
    >
      <span id={`${id}-label`} className="prayer-country__label">國家或地區</span>
      <button
        className="prayer-country__trigger"
        ref={buttonRef}
        type="button"
        aria-labelledby={`${id}-label ${id}-selection`}
        aria-expanded={open && !disabled}
        aria-controls={panelId}
        disabled={disabled}
        onClick={() => open ? setOpen(false) : openPicker()}
      >
        <span id={`${id}-selection`}>{country?.localLabel || "選擇國家或地區"}</span>
        <span className="prayer-country__chevron" aria-hidden="true" />
      </button>
      <div id={panelId} hidden={!open || disabled}>
        {open && !disabled ? (
          <div className="prayer-country__panel">
            <input
              ref={inputRef}
              type="search"
              role="combobox"
              aria-label="搜尋國家或地區"
              aria-autocomplete="list"
              aria-expanded="true"
              aria-controls={listId}
              aria-activedescendant={activeCountry ? optionId(activeCountry.iso) : undefined}
              placeholder="例如：日本、Japan、JP"
              autoComplete="off"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setActiveIndex(-1);
                if (listRef.current) listRef.current.scrollTop = 0;
              }}
              onKeyDown={handleSearchKey}
            />
            <div id={listId} ref={listRef} className="prayer-country__list" role="listbox" aria-label="國家或地區選項">
              {options.map((option, index) => (
                <div
                  key={option.iso}
                  id={optionId(option.iso)}
                  role="option"
                  aria-selected={option.iso === country?.iso}
                  className={index === activeIndex ? "is-active" : undefined}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => chooseCountry(option)}
                >
                  <span>{option.localLabel}</span>
                  <small>{option.country} · {option.iso}</small>
                </div>
              ))}
            </div>
            {!options.length ? <p role="status">找不到符合的國家或地區。</p> : null}
          </div>
        ) : null}
      </div>

      <style jsx>{`
        .prayer-country {
          display: grid;
          gap: 0.4rem;
          min-width: 0;
        }

        .prayer-country__label {
          color: var(--text-2);
          font-size: 0.85rem;
          font-weight: 700;
        }

        .prayer-country__trigger,
        .prayer-country__panel input {
          box-sizing: border-box;
          width: 100%;
          min-width: 0;
          min-height: 44px;
          padding: 0.5rem 0.8rem;
          border: 1px solid var(--line-2);
          border-radius: var(--radius-md);
          background: var(--surface-2);
          color: var(--text-1);
          font: inherit;
        }

        .prayer-country__trigger {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 0.75rem;
          text-align: start;
          cursor: pointer;
        }

        .prayer-country__trigger:focus-visible,
        .prayer-country__panel input:focus-visible {
          outline: 2px solid var(--accent);
          outline-offset: 2px;
        }

        .prayer-country__chevron {
          width: 0.48rem;
          height: 0.48rem;
          margin-inline-end: 0.15rem;
          border: solid currentColor;
          border-width: 0 2px 2px 0;
          transform: rotate(45deg);
        }

        [aria-expanded="true"] > .prayer-country__chevron {
          transform: rotate(225deg);
        }

        .prayer-country__panel {
          display: grid;
          gap: 0.5rem;
          border: 1px solid var(--line-1);
          border-radius: var(--radius-md);
          padding: 0.5rem;
          background: var(--surface-1);
        }

        .prayer-country__panel input {
          font-size: 1rem;
        }

        .prayer-country__list {
          position: relative;
          max-block-size: min(15rem, 38dvh);
          overflow-y: auto;
          overscroll-behavior-y: contain;
        }

        [role="option"] {
          display: flex;
          flex-wrap: wrap;
          align-content: center;
          align-items: baseline;
          gap: 0.1rem 0.55rem;
          min-height: 44px;
          padding: 0.4rem 0.65rem;
          border-radius: var(--radius-sm);
          color: var(--text-1);
          cursor: pointer;
        }

        [role="option"] small,
        .prayer-country__panel p {
          color: var(--text-2);
        }

        [aria-selected="true"] {
          color: var(--accent-text);
        }

        [role="option"]:hover,
        .is-active {
          background: var(--surface-3);
        }

        .prayer-country__panel p {
          margin: 0;
          padding: 0.2rem 0.4rem;
          font-size: 0.85rem;
        }
      `}</style>
    </div>
  );
}
