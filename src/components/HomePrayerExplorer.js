"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useAudio } from "@/context/AudioContext";
import { getDictionary, localizePath, normalizeLocale } from "@/lib/i18n";
import PrayerCard from "@/components/PrayerCard";
import { isPlayableVoiceHref } from "@/lib/voice";

// Pseudo-category: not a real HomeCategory row, it just means "no category filter".
const POPULAR_SLUG = "popular";
const DEFAULT_SORT = "responses";
const DEFAULT_LIMIT = 12;
const SUGGESTION_LIMIT = 6;
const FALLBACK_CATEGORY_LIMIT = 3;
const SEARCH_DEBOUNCE = 450;
const CATEGORY_BACKGROUND_FALLBACKS = {
  career: "/img/categories/personal.jpg",
  family: "/img/categories/popular.jpg",
  youth: "/img/categories/gospel.jpg",
};

function buildQuery(params = {}) {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value === undefined || value === null || value === "") return;
    query.set(key, String(value));
  });
  const qs = query.toString();
  return qs ? `?${qs}` : "";
}

async function fetchCards(query, signal) {
  const response = await fetch(`/api/home-cards${query}`, {
    cache: "no-store",
    signal,
  });
  if (!response.ok) {
    throw new Error(`Failed to load cards (${response.status})`);
  }
  return response.json();
}

function getCategoryBackground(slug) {
  if (!slug) return "";
  if (CATEGORY_BACKGROUND_FALLBACKS[slug]) return CATEGORY_BACKGROUND_FALLBACKS[slug];
  return `/img/categories/${slug}.jpg`;
}

function formatResponseCount(count) {
  const safe = Number(count) || 0;
  if (safe >= 1000) {
    return `${(safe / 1000).toFixed(1).replace(/\.0$/, "")}k`;
  }
  return `${safe}`;
}

function getAuthorName(card, text) {
  return card?.owner?.name?.trim?.() || text.anonymous;
}

function buildPrimaryTrack(card, text) {
  if (!isPlayableVoiceHref(card?.voiceHref)) return null;
  return {
    id: `card-${card.id}-primary`,
    voiceUrl: card.voiceHref,
    speaker: getAuthorName(card, text),
    message: card.title || "",
    avatarUrl: card?.owner?.avatarUrl?.trim?.() || "",
    requestTitle: card.title || text.prayerRecording,
  };
}

function dedupeTracks(tracks) {
  const source = Array.isArray(tracks) ? tracks : [];
  const seen = new Set();
  const result = [];

  for (const track of source) {
    if (!track?.voiceUrl) continue;
    const key = track.voiceUrl;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(track);
  }
  return result;
}

export default function HomePrayerExplorer({
  initialCategories = [],
  initialCards = [],
  initialActiveSlug = POPULAR_SLUG,
  cardLimit = DEFAULT_LIMIT,
  intro = null,
  initialSort = DEFAULT_SORT,
  showSortControls = false,
  sortOptions = null,
  mobileCardLimit = 0,
  viewAllHref = "",
  viewAllLabel = "",
  locale: localeProp = "zh-TW",
}) {
  const locale = normalizeLocale(localeProp);
  const text = getDictionary(locale).explorer;
  const { setQueue, playTrack, setIsExpanded } = useAudio();
  const resolvedCardLimit = Number.isFinite(cardLimit) && cardLimit > 0 ? Math.floor(cardLimit) : DEFAULT_LIMIT;
  const resolvedSortOptions = useMemo(
    () =>
      Array.isArray(sortOptions) && sortOptions.length
        ? sortOptions
        : [
            { key: "responses", label: text.sortByResponses },
            { key: "recent", label: text.sortByRecent },
          ],
    [sortOptions, text.sortByRecent, text.sortByResponses]
  );

  const [categories] = useState(initialCategories);
  const [activeCategory, setActiveCategory] = useState(initialActiveSlug);
  const [sortOrder, setSortOrder] = useState(initialSort || DEFAULT_SORT);
  const [searchQuery, setSearchQuery] = useState("");
  const [page, setPage] = useState(1);
  const [isMobile, setIsMobile] = useState(false);
  const [reload, setReload] = useState(0);
  const [result, setResult] = useState(null);

  const headingRef = useRef(null);
  const skipSearchDelay = useRef(false);

  useEffect(() => {
    if (!mobileCardLimit) return;
    const viewport = window.matchMedia("(max-width: 640px)");
    const updateViewport = () => {
      setIsMobile(viewport.matches);
      setPage(1);
    };
    updateViewport();
    viewport.addEventListener("change", updateViewport);
    return () => viewport.removeEventListener("change", updateViewport);
  }, [mobileCardLimit]);

  const topCategories = useMemo(() => categories.slice(0, 5), [categories]);

  const categoryItems = useMemo(() => {
    return [
      {
        slug: POPULAR_SLUG,
        name: text.popularPrayer,
        description: text.popularDescription,
        background: "/img/categories/popular.jpg",
      },
      ...topCategories.map((item) => ({
        ...item,
        background: getCategoryBackground(item.slug),
      })),
    ];
  }, [text.popularDescription, text.popularPrayer, topCategories]);
  const fallbackCategories = useMemo(
    () =>
      categoryItems
        .filter((item) => item?.slug && item.slug !== POPULAR_SLUG)
        .slice(0, FALLBACK_CATEGORY_LIMIT),
    [categoryItems]
  );

  const trimmedQuery = searchQuery.trim();
  const isShowingSearchResults = Boolean(trimmedQuery);
  const pageSize = isMobile ? mobileCardLimit : resolvedCardLimit;
  const useInitialCards = page === 1 && !trimmedQuery && activeCategory === initialActiveSlug &&
    sortOrder === (initialSort || DEFAULT_SORT);
  const query = buildQuery({
    category: !trimmedQuery && activeCategory !== POPULAR_SLUG ? activeCategory : undefined,
    search: trimmedQuery,
    sort: sortOrder,
    limit: pageSize + 1,
    skip: (page - 1) * pageSize,
  });

  useEffect(() => {
    if (useInitialCards) return;
    const controller = new AbortController();
    const loadPage = async () => {
      try {
        const cards = await fetchCards(query, controller.signal);
        if (!controller.signal.aborted) setResult({ query, reload, cards });
      } catch (error) {
        if (controller.signal.aborted) return;
        console.warn("[HomePrayerExplorer] load failed", error);
        setResult({ query, reload, error: true });
      }
    };
    const delay = trimmedQuery && page === 1 && !skipSearchDelay.current ? SEARCH_DEBOUNCE : 0;
    const timeout = setTimeout(loadPage, delay);
    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [page, query, reload, trimmedQuery, useInitialCards]);

  const currentResult = result?.query === query && result.reload === reload ? result : null;
  const pageCards = useInitialCards ? initialCards : currentResult?.cards;
  const displayCards = useMemo(() => pageCards?.slice(0, pageSize) ?? [], [pageCards, pageSize]);
  const displayIsLoading = !useInitialCards && !currentResult;
  const displayError = currentResult?.error && (trimmedQuery ? text.searchFailed : text.loadFailed);
  const hasNextPage = (pageCards?.length ?? 0) > pageSize;

  const isSearchLoading = isShowingSearchResults && displayIsLoading;
  const searchError = isShowingSearchResults && displayError;
  const suggestions = isShowingSearchResults ? displayCards.slice(0, SUGGESTION_LIMIT) : [];
  const hasSearched = isShowingSearchResults && !displayIsLoading;
  const showSuggestions = isShowingSearchResults && page === 1;

  const handleCategorySelect = (slug) => {
    setActiveCategory(slug);
    setSearchQuery("");
    setPage(1);
  };

  const handleSortChange = (sort) => {
    skipSearchDelay.current = true;
    setSortOrder(sort);
    setPage(1);
  };

  const handleSearchChange = (event) => {
    skipSearchDelay.current = false;
    setSearchQuery(event.target.value);
    setPage(1);
  };

  const handleResetToPopular = () => handleCategorySelect(POPULAR_SLUG);

  const handleRetryLoad = () => {
    skipSearchDelay.current = true;
    setReload((value) => value + 1);
  };

  const handleSearchSubmit = () => {
    if (!trimmedQuery) return;
    setPage(1);
    handleRetryLoad();
  };

  const handleQuickTagSearch = (keyword) => {
    setSearchQuery(keyword);
    setPage(1);
    handleRetryLoad();
  };

  const handlePageChange = (nextPage) => {
    skipSearchDelay.current = true;
    setPage(nextPage);
    headingRef.current?.focus({ preventScroll: true });
    headingRef.current?.scrollIntoView({ block: "start" });
  };

  useEffect(() => {
    if (displayIsLoading) return;
    const tracks = dedupeTracks(displayCards.map((card) => buildPrimaryTrack(card, text)));
    setQueue(tracks, -1);
  }, [displayIsLoading, displayCards, setQueue, text]);

  const handlePlayCard = useCallback(
    (event, card) => {
      event.preventDefault();
      event.stopPropagation();
      const track = buildPrimaryTrack(card, text);
      if (!track) return;
      setQueue([track], 0);
      playTrack(track);
      setIsExpanded?.(true);
    },
    [playTrack, setIsExpanded, setQueue, text]
  );

  const headingText = isShowingSearchResults
    ? `${text.headingSearch}: "${trimmedQuery}"`
    : activeCategory !== POPULAR_SLUG
      ? text.headingCards
      : sortOrder === "recent"
        ? text.headingLatest
        : sortOrder === "responses"
          ? text.headingPopular
          : text.headingCards;

  return (
    <section className="section home-explorer">
      <div className="home-explorer__header">
        <div className="home-explorer__intro">
          {intro?.eyebrow ? <span className="home-explorer__badge">{intro.eyebrow}</span> : null}
          <h2>{intro?.title || text.defaultIntroTitle}</h2>
          <p className="home-explorer__intro-text">
            {intro?.copy || text.defaultIntroCopy}
          </p>
          <div className="home-explorer__intro-actions">
            {intro?.primaryHref && intro?.primaryLabel ? (
              <Link
                href={intro.primaryHref}
                className="home-explorer__intro-action home-explorer__intro-action--primary"
                prefetch={false}
              >
                {intro.primaryLabel}
              </Link>
            ) : null}
            {intro?.secondaryHref && intro?.secondaryLabel ? (
              <Link
                href={intro.secondaryHref}
                className="home-explorer__intro-action"
                prefetch={false}
              >
                {intro.secondaryLabel}
              </Link>
            ) : null}
          </div>
        </div>
        <div className="home-explorer__search-card">
          <div className="home-explorer__search-head">
            <p className="home-explorer__search-title">{text.searchTitle}</p>
            <p className="home-explorer__search-helper">{text.searchHelper}</p>
          </div>
          <div className="home-explorer__search">
            <label htmlFor="home-explorer-search" className="sr-only">
              {text.searchLabel}
            </label>
            <input
              id="home-explorer-search"
              type="search"
              placeholder={text.searchPlaceholder}
              value={searchQuery}
              onChange={handleSearchChange}
              className="home-explorer__search-input"
              autoComplete="off"
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  handleSearchSubmit();
                }
              }}
            />
            <button
              type="button"
              className="home-explorer__search-button"
              onClick={handleSearchSubmit}
              disabled={!trimmedQuery || isSearchLoading}
            >
              {isSearchLoading ? text.searching : text.searchButton}
            </button>
            {showSuggestions ? (
              <div className="home-explorer__suggestions" role="listbox" aria-label={text.suggestionsLabel}>
                {isSearchLoading ? (
                  <div className="home-explorer__suggestion home-explorer__suggestion--status">
                    {text.searching}
                  </div>
                ) : null}
                {searchError ? (
                  <div className="home-explorer__suggestion home-explorer__suggestion--status home-explorer__suggestion--error">
                    {searchError}
                  </div>
                ) : null}
                {!isSearchLoading && !searchError && hasSearched && suggestions.length === 0 ? (
                  <>
                    <div
                      className="home-explorer__suggestion home-explorer__suggestion--status muted"
                      role="status"
                      aria-live="polite"
                    >
                      {text.noSearchResults}
                    </div>
                    <div className="home-explorer__suggestion-actions">
                      <button
                        type="button"
                        className="home-explorer__action-btn"
                        onClick={handleResetToPopular}
                      >
                        {text.resetToPopular}
                      </button>
                    </div>
                    {fallbackCategories.length ? (
                      <div className="home-explorer__suggestion-tag-list" role="group" aria-label={text.fallbackCategoriesLabel}>
                        {fallbackCategories.map((item) => (
                          <button
                            key={`fallback-${item.slug}`}
                            type="button"
                            className="home-explorer__suggestion-tag"
                            onClick={() => void handleCategorySelect(item.slug)}
                          >
                            {item.name}
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </>
                ) : null}
                {suggestions.map((item) => {
                  if (!item) return null;
                  const detailHref = localizePath(`/prayfor/${item.id}`, locale);
                  return (
                    <Link
                      key={item.id}
                      href={detailHref}
                      className="home-explorer__suggestion"
                      prefetch={false}
                    >
                      <span className="home-explorer__suggestion-title">{item.title}</span>
                      <span className="home-explorer__suggestion-meta">
                        {item.category?.name || text.prayer}
                      </span>
                    </Link>
                  );
                })}
              </div>
            ) : null}
          </div>
          <div className="home-explorer__quick-tags" role="group" aria-label={text.searchHelper}>
            {text.quickTags.map((tag, index) => {
              const isActiveTag = trimmedQuery === tag;
              return (
                <button
                  key={`${tag}-${index}`}
                  type="button"
                  className={`home-explorer__quick-tag${isActiveTag ? " is-active" : ""}`}
                  onClick={() => handleQuickTagSearch(tag)}
                >
                  {tag}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="home-category-grid">
        {categoryItems.map((category) => {
          const isActive = !isShowingSearchResults && category.slug === activeCategory;
          return (
            <button
              key={category.slug}
              type="button"
              className={`home-category-card${isActive ? " is-active" : ""}`}
              onClick={() => handleCategorySelect(category.slug)}
            >
              <span
                className="home-category-card__bg"
                style={category.background ? { backgroundImage: `url(${category.background})` } : undefined}
                aria-hidden
              />
              <span className="home-category-card__content">
                <span className="home-category-card__name">{category.name}</span>
                <span className="home-category-card__description">{category.description || text.noDescription}</span>
              </span>
            </button>
          );
        })}
      </div>

      <div className="home-cards">
        <div className="home-cards__header" aria-live="polite">
          <h3 ref={headingRef} tabIndex={-1}>{headingText}</h3>
          {showSortControls ? (
            <div className="home-cards__sort" role="group" aria-label={text.sortLabel}>
              {resolvedSortOptions.map((option) => (
                <button
                  key={option.key}
                  type="button"
                  className={`home-cards__sort-btn${sortOrder === option.key ? " is-active" : ""}`}
                  aria-pressed={sortOrder === option.key}
                  title={option.helper || undefined}
                  onClick={() => handleSortChange(option.key)}
                >
                  {option.label}
                </button>
              ))}
            </div>
          ) : null}
          {displayIsLoading ? <span className="home-cards__status">{text.loading}</span> : null}
          {displayError ? <span className="home-cards__status error">{displayError}</span> : null}
          {displayError ? (
            <button type="button" className="home-explorer__action-btn home-explorer__action-btn--ghost" onClick={handleRetryLoad}>
              {text.retry}
            </button>
          ) : null}
        </div>

        <div className="home-card-grid" aria-busy={displayIsLoading}>
          {displayCards.map((card) => {
            const responseCount =
              card?.responseCount ?? card?._count?.responses ?? card?.responsesCount ?? 0;
            const detailHref = localizePath(`/prayfor/${card.id}`, locale);
            const authorName = getAuthorName(card, text);

            return (
              <PrayerCard
                key={card.id}
                card={card}
                href={detailHref}
                responseCount={responseCount}
                coverLabel={`${text.viewCard} "${card.title}"`}
                categoryName={card.category?.name || text.categoryFallback}
                voiceLabel={text.hasVoice}
                prayingLabel={
                  responseCount === 0
                    ? text.noResponseYet
                    : `${formatResponseCount(responseCount)} ${text.respondingCount}`
                }
                authorLabel={text.author}
                authorName={authorName}
                playLabel={text.playAudio}
                onPlay={handlePlayCard}
              />
            );
          })}

          {!displayIsLoading && !displayError && displayCards.length === 0 ? (
            <div className="home-card__empty" role="status" aria-live="polite">
              <p>{text.empty}</p>
              <div className="home-card__empty-actions">
                <button type="button" className="home-explorer__action-btn" onClick={handleResetToPopular}>
                  {text.backToPopular}
                </button>
                {fallbackCategories[0] ? (
                  <button
                    type="button"
                    className="home-explorer__action-btn home-explorer__action-btn--ghost"
                    onClick={() => void handleCategorySelect(fallbackCategories[0].slug)}
                  >
                    {text.switchToCategory} "{fallbackCategories[0].name}"
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>
        {page > 1 || hasNextPage ? (
          <nav className="home-cards__pagination" aria-label={text.paginationLabel}>
            <button
              type="button"
              className="home-explorer__action-btn"
              onClick={() => handlePageChange(page - 1)}
              disabled={page === 1}
            >
              {text.previousPage}
            </button>
            <span aria-current="page" aria-live="polite">
              {text.pageNumber.replace("{page}", String(page))}
            </span>
            <button
              type="button"
              className="home-explorer__action-btn"
              onClick={() => handlePageChange(page + 1)}
              disabled={!hasNextPage}
            >
              {text.nextPage}
            </button>
          </nav>
        ) : null}
        {viewAllHref && viewAllLabel && displayCards.length > 0 ? (
          <div className="home-explorer__view-all">
            <Link href={viewAllHref} className="home-explorer__intro-action" prefetch={false}>
              {viewAllLabel}
            </Link>
          </div>
        ) : null}
      </div>
    </section>
  );
}
