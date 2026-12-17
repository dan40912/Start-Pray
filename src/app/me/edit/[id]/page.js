"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";

import CardVoiceRecorder from "@/components/prayer-recorder/CardVoiceRecorder";
import PrayerCoverUpload from "@/components/PrayerCoverUpload";
import PrayerLocationField from "@/components/PrayerLocationField";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import { MAX_CARD_DESCRIPTION_LENGTH } from "@/lib/card-limits";
import { parseCardMeta } from "@/lib/card-meta";
import { findCountryFocus } from "@/lib/countryFocus";

const APPROXIMATE_LOCATION_LABEL = "\u5927\u81f4\u4f4d\u7f6e";
const TAIPEI_LOCATION = {
  locationKey: "",
  locationCity: APPROXIMATE_LOCATION_LABEL,
  locationCountry: "",
  locationLat: "25.033000",
  locationLng: "121.565400",
};

const EMPTY_FORM = {
  title: "",
  description: "",
  image: "",
  alt: "",
  slug: "",
  tags: "",
  meta: "",
  detailsHref: "",
  voiceHref: "",
  categoryId: "",
  ...TAIPEI_LOCATION,
  isPrivate: false,
};
function mapCardToForm(card) {
  if (!card) return EMPTY_FORM;
  const { info } = parseCardMeta(card.meta);
  const country = findCountryFocus(card.locationCountry);
  return {
    title: card.title ?? "",
    description: card.description ?? "",
    image: card.image ?? "",
    alt: card.alt ?? "",
    slug: card.slug ?? "",
    tags: Array.isArray(card.tags) ? card.tags.join(", ") : "",
    meta: info.join("\n"),
    detailsHref: card.detailsHref ?? "",
    voiceHref: card.voiceHref ?? "",
    categoryId: card.category?.id ? String(card.category.id) : "",
    locationKey: country?.key || "",
    locationCity: country?.city || APPROXIMATE_LOCATION_LABEL,
    locationCountry: country?.country || "",
    locationLat: card.locationLat != null ? String(card.locationLat) : TAIPEI_LOCATION.locationLat,
    locationLng: card.locationLng != null ? String(card.locationLng) : TAIPEI_LOCATION.locationLng,
    isPrivate: Boolean(card.isPrivate),
  };
}

export default function CustomerPortalEditCardPage() {
  const params = useParams();
  const router = useRouter();
  const cardId = params?.id;

  const [form, setForm] = useState(EMPTY_FORM);
  const [card, setCard] = useState(null);
  const [categories, setCategories] = useState([]);
  const [status, setStatus] = useState(null);
  const [showLocationPicker, setShowLocationPicker] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [isUploadingVoice, setIsUploadingVoice] = useState(false);

  const tagsPreview = useMemo(
    () =>
      form.tags
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean),
    [form.tags]
  );

  const metaPreview = useMemo(
    () =>
      form.meta
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean),
    [form.meta]
  );
  useEffect(() => {
    let active = true;

    const loadInitial = async () => {
      if (!cardId) {
        setStatus({ type: "error", message: "找不到代禱編號" });
        setLoading(false);
        return;
      }

      try {
        setLoading(true);
        const [cardRes, categoriesRes] = await Promise.all([
          fetch(`/api/customer/cards/${cardId}`, { cache: "no-store" }),
          fetch("/api/home-categories", { cache: "no-store" }),
        ]);

        if (!cardRes.ok) {
          const payload = await cardRes.json().catch(() => null);
          throw new Error(payload?.message || "無法載入代禱");
        }
        const cardData = await cardRes.json();

        if (!categoriesRes.ok) {
          const payload = await categoriesRes.json().catch(() => null);
          throw new Error(payload?.message || "無法載入分類清單");
        }
        const categoryData = await categoriesRes.json();

        if (!active) return;

        setCard(cardData);
        setCategories(categoryData);
        setForm(mapCardToForm(cardData));
      } catch (error) {
        if (active) {
          setStatus({ type: "error", message: error.message || "載入資料時發生錯誤" });
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    loadInitial();

    return () => {
      active = false;
    };
  }, [cardId]);

  const updateField = (field) => (event) => {
    const value = event.target.type === "checkbox" ? event.target.checked : event.target.value;
    setForm((prev) => ({ ...prev, [field]: value }));
  };

  const updateLocation = (nextLocation) => {
    setForm((prev) => ({ ...prev, ...nextLocation }));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!cardId || saving || isUploadingImage || isUploadingVoice) return;

    if (!form.categoryId) {
      setStatus({ type: "error", message: "請選擇分類" });
      return;
    }

    setSaving(true);
    setStatus(null);

    const payload = {
      title: form.title.trim(),
      description: form.description,
      image: form.image,
      alt: form.alt,
      slug: form.slug,
      tags: tagsPreview,
      meta: metaPreview,
      detailsHref: form.detailsHref,
      voiceHref: form.voiceHref,
      locationKey: form.locationKey,
      locationCity: form.locationCity.trim(),
      locationCountry: form.locationCountry.trim(),
      locationLat: form.locationLat.trim(),
      locationLng: form.locationLng.trim(),
      isPrivate: Boolean(form.isPrivate),
      categoryId: Number(form.categoryId),
    };

    try {
      const response = await fetch(`/api/customer/cards/${cardId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(data?.message || "更新代禱失敗");
      }

      const updated = await response.json();
      setCard(updated);
      setForm(mapCardToForm(updated));
      setStatus({
        type: "success",
        message: "已儲存變更。",
      });
    } catch (error) {
      setStatus({ type: "error", message: error.message || "更新失敗" });
    } finally {
      setSaving(false);
    }
  };

  const handleBack = () => {
    router.push("/me");
  };

  return (
    <>
      <SiteHeader activePath="/me" />
      <main className="cp-main">
        <section className="cp-section cp-section--form">
          <div className="cp-section__head">
            <div>
              <h2>編輯代禱</h2>
              <p>更新內容、分享資訊與分類，讓社群更了解這項代禱。</p>
            </div>
            <button type="button" className="cp-button cp-button--ghost" onClick={handleBack}>
              返回我的總覽
            </button>
          </div>

          {loading ? (
            <p>資料載入中…</p>
          ) : card ? (
            <form className="cp-card-form" onSubmit={handleSubmit}>

              <label>
                <span>標題 *</span>
                <input type="text" value={form.title} onChange={updateField("title")} required />
              </label>

              <label>
                <span>代禱內容</span>
                <textarea
                  rows={4}
                  value={form.description}
                  onChange={updateField("description")}
                  maxLength={MAX_CARD_DESCRIPTION_LENGTH}
                />
              </label>

              <CardVoiceRecorder
                value={form.voiceHref}
                onChange={(url) => setForm((prev) => ({ ...prev, voiceHref: url }))}
                onUploadingChange={setIsUploadingVoice}
                disabled={saving}
              />

              <div className="cp-form__grid">
                <label>
                  <span>分類 *</span>
                  <select value={form.categoryId} onChange={updateField("categoryId")} required>
                    <option value="" disabled>
                      請選擇分類
                    </option>
                    {categories.map((category) => (
                      <option key={category.id} value={category.id}>
                        {category.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <PrayerCoverUpload
                image={form.image}
                onChange={(image) => setForm((prev) => ({ ...prev, image }))}
                onStatus={setStatus}
                onUploadingChange={setIsUploadingImage}
                disabled={saving || isUploadingImage}
              />

              {/* 地圖很重，等使用者想改位置時才載入。 */}
              {showLocationPicker ? (
                <PrayerLocationField value={form} onChange={updateLocation} disabled={saving} />
              ) : (
                <div className="cp-location-summary">
                  <span>
                    地圖上的大概位置：
                    {form.locationCity && form.locationCity !== APPROXIMATE_LOCATION_LABEL
                      ? form.locationCity
                      : form.locationCountry || "已設定"}
                  </span>
                  <button
                    type="button"
                    className="cp-button cp-button--ghost"
                    onClick={() => setShowLocationPicker(true)}
                    disabled={saving}
                  >
                    調整位置
                  </button>
                </div>
              )}

              <div className="cp-private-toggle">
                <label>
                  <input
                    type="checkbox"
                    checked={form.isPrivate}
                    onChange={updateField("isPrivate")}
                  />
                  <span>
                    <strong>不公開內容，地圖上只顯示大概位置</strong>
                    <small>
                      勾選後，前台不顯示標題、內文、圖片、上傳者與詳情頁；全球禱告室只保留大概位置。
                    </small>
                  </span>
                </label>
              </div>

              <div className="cp-form__preview">
                <strong>儲存前快速檢查</strong>
                <ul>
                  <li>標題：{form.title || "--"}</li>
                  <li>
                    分類：
                    {categories.find((item) => String(item.id) === form.categoryId)?.name || "--"}
                  </li>
                </ul>
              </div>

              {/* 訊息放在按鈕旁邊：按下儲存後使用者的視線就在這裡。 */}
              {status ? (
                <div className={`cp-alert cp-alert--${status.type}`} role="status" aria-live="polite">
                  {status.message}
                  {status.type === "success" && !form.isPrivate && card?.id ? (
                    <>
                      {" "}
                      <Link href={`/prayfor/${card.id}`} prefetch={false}>
                        查看代禱頁
                      </Link>
                    </>
                  ) : null}
                </div>
              ) : null}

              <div className="cp-form__actions">
                <button
                  type="button"
                  className="cp-button cp-button--ghost"
                  onClick={handleBack}
                  disabled={saving}
                >
                  取消
                </button>
                <button type="submit" className="cp-button" disabled={saving || isUploadingVoice || isUploadingImage}>
                  {saving ? "儲存中…" : "儲存變更"}
                </button>
              </div>
            </form>
          ) : (
            <div className="cp-alert cp-alert--error">找不到這則代禱</div>
          )}
        </section>
      </main>
      <SiteFooter />
      <style jsx>{`
        .cp-location-summary {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          justify-content: space-between;
          gap: 0.75rem;
          border: 1px solid rgba(148, 163, 184, 0.28);
          border-radius: 14px;
          padding: 0.9rem;
        }

        .cp-private-toggle {
          border: 1px solid rgba(37, 99, 235, 0.22);
          border-radius: 14px;
          background: rgba(37, 99, 235, 0.08);
          padding: 0.9rem;
        }

        .cp-private-toggle label {
          display: flex;
          align-items: flex-start;
          gap: 0.75rem;
        }

        .cp-private-toggle input {
          width: 20px;
          height: 20px;
          margin-top: 0.15rem;
          accent-color: #2563eb;
        }

        .cp-private-toggle span {
          display: grid;
          gap: 0.25rem;
        }

        .cp-private-toggle small {
          color: var(--text-2);
          line-height: 1.55;
        }

      `}</style>
    </>
  );
}
