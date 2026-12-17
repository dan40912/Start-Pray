"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import PrayerCountryPicker from "@/components/PrayerCountryPicker";
import { countryToLocationPayload, findCountryFocus, TAIPEI_LOCATION } from "@/lib/countryFocus";

const TEXT = {
  approximateLocation: "\u5927\u81f4\u4f4d\u7f6e",
  chooseApproximateLocation: "\u9078\u53d6\u5927\u81f4\u4f4d\u7f6e",
  dragHint: "先選國家或地區，也可以用下方地圖調整大致位置。",
  dragMapAria: "\u62d6\u66f3\u5730\u5716\u8abf\u6574\u5927\u81f4\u4f4d\u7f6e",
  zoomControls: "\u5730\u5716\u7e2e\u653e\u63a7\u5236",
};

const APPROXIMATE_LOCATION_LABEL = TEXT.approximateLocation;
const TAIPEI_POINT = { lat: Number(TAIPEI_LOCATION.locationLat), lng: Number(TAIPEI_LOCATION.locationLng) };
const DEFAULT_ZOOM = 5;
const MIN_ZOOM = 3;
const MAX_ZOOM = 16;
const TILE_SIZE = 256;
const VIRTUAL_MAP_WIDTH = 760;
const VIRTUAL_MAP_HEIGHT = 420;
const TILE_BUFFER_RATIO = 0.75;

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function roundCoordinate(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return "";
  return numeric.toFixed(6);
}

function normalizePoint(value) {
  const lat = Number(value?.lat);
  const lng = Number(value?.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return TAIPEI_POINT;
  return {
    lat: clamp(lat, -85.0511, 85.0511),
    lng: ((lng + 540) % 360) - 180,
  };
}

function latLngToWorld(lat, lng, zoom) {
  const size = TILE_SIZE * 2 ** zoom;
  const safeLat = clamp(Number(lat), -85.0511, 85.0511);
  const sinLat = Math.sin((safeLat * Math.PI) / 180);

  return {
    x: ((Number(lng) + 180) / 360) * size,
    y: (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * size,
    size,
  };
}

function worldToLatLng(x, y, zoom) {
  const size = TILE_SIZE * 2 ** zoom;
  const lng = (x / size) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * y) / size;
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));

  return normalizePoint({ lat, lng });
}

function buildMapTiles(point, zoom) {
  const center = latLngToWorld(point.lat, point.lng, zoom);
  const bufferX = VIRTUAL_MAP_WIDTH * TILE_BUFFER_RATIO;
  const bufferY = VIRTUAL_MAP_HEIGHT * TILE_BUFFER_RATIO;
  const startX = center.x - VIRTUAL_MAP_WIDTH / 2;
  const startY = center.y - VIRTUAL_MAP_HEIGHT / 2;
  const renderStartX = startX - bufferX;
  const renderStartY = startY - bufferY;
  const renderWidth = VIRTUAL_MAP_WIDTH + bufferX * 2;
  const renderHeight = VIRTUAL_MAP_HEIGHT + bufferY * 2;
  const minTileX = Math.floor(renderStartX / TILE_SIZE);
  const maxTileX = Math.floor((renderStartX + renderWidth) / TILE_SIZE);
  const minTileY = Math.floor(renderStartY / TILE_SIZE);
  const maxTileY = Math.floor((renderStartY + renderHeight) / TILE_SIZE);
  const maxTile = 2 ** zoom;
  const tiles = [];

  for (let y = minTileY; y <= maxTileY; y += 1) {
    if (y < 0 || y >= maxTile) continue;

    for (let x = minTileX; x <= maxTileX; x += 1) {
      const wrappedX = ((x % maxTile) + maxTile) % maxTile;
      tiles.push({
        key: `${zoom}-${wrappedX}-${y}`,
        src: `https://tile.openstreetmap.org/${zoom}/${wrappedX}/${y}.png`,
        left: ((x * TILE_SIZE - startX) / VIRTUAL_MAP_WIDTH) * 100,
        top: ((y * TILE_SIZE - startY) / VIRTUAL_MAP_HEIGHT) * 100,
        width: (TILE_SIZE / VIRTUAL_MAP_WIDTH) * 100,
        height: (TILE_SIZE / VIRTUAL_MAP_HEIGHT) * 100,
      });
    }
  }

  return { center, tiles };
}

function toLocationPayload(point) {
  return {
    locationKey: "",
    locationCity: APPROXIMATE_LOCATION_LABEL,
    locationCountry: "",
    locationLat: roundCoordinate(point.lat),
    locationLng: roundCoordinate(point.lng),
  };
}

export default function PrayerLocationField({ disabled = false, onChange, value }) {
  const initialPoint = normalizePoint({
    lat: value?.locationLat ?? TAIPEI_POINT.lat,
    lng: value?.locationLng ?? TAIPEI_POINT.lng,
  });
  const [point, setPoint] = useState(initialPoint);
  const [zoom, setZoom] = useState(DEFAULT_ZOOM);
  const [isDragging, setIsDragging] = useState(false);
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const [showPrecisionMap, setShowPrecisionMap] = useState(false);
  const dragRef = useRef(null);
  const pendingPointRef = useRef(null);
  const frameRef = useRef(null);
  const mapView = useMemo(
    () => showPrecisionMap ? buildMapTiles(point, zoom) : null,
    [point, zoom, showPrecisionMap]
  );
  const selectedCountry = useMemo(
    () => findCountryFocus(value?.locationCountry),
    [value?.locationCountry]
  );
  useEffect(() => {
    if (value?.locationLat == null || value?.locationLng == null) return;
    const nextPoint = normalizePoint({ lat: value.locationLat, lng: value.locationLng });
    setPoint((current) => {
      if (
        Math.abs(Number(current.lat) - Number(nextPoint.lat)) < 0.000001 &&
        Math.abs(Number(current.lng) - Number(nextPoint.lng)) < 0.000001
      ) {
        return current;
      }
      return nextPoint;
    });
  }, [value?.locationLat, value?.locationLng]);

  useEffect(
    () => () => {
      if (frameRef.current) window.cancelAnimationFrame(frameRef.current);
    },
    []
  );

  const updatePoint = (nextPoint) => {
    const normalizedPoint = normalizePoint(nextPoint);
    setPoint(normalizedPoint);
    onChange(toLocationPayload(normalizedPoint));
  };

  const handleCountryChange = (country) => {
    setZoom(clamp(country.mapZoom || DEFAULT_ZOOM, MIN_ZOOM, MAX_ZOOM));
    setPoint(normalizePoint({ lat: country.lat, lng: country.lng }));
    onChange(countryToLocationPayload(country));
  };

  const changeZoom = (direction) => {
    setZoom((current) => clamp(current + direction, MIN_ZOOM, MAX_ZOOM));
  };

  const handlePointerDown = (event) => {
    if (disabled) return;
    if (event.pointerType !== "touch") {
      event.preventDefault();
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    setIsDragging(true);
    setDragOffset({ x: 0, y: 0 });
    pendingPointRef.current = null;
    dragRef.current = {
      startX: event.clientX,
      startY: event.clientY,
      center: mapView.center,
    };
  };

  const handlePointerMove = (event) => {
    if (!isDragging || disabled || !dragRef.current) return;
    if (event.pointerType !== "touch") {
      event.preventDefault();
    }
    const rect = event.currentTarget.getBoundingClientRect();
    const offsetX = event.clientX - dragRef.current.startX;
    const offsetY = event.clientY - dragRef.current.startY;
    const dx = (offsetX / rect.width) * VIRTUAL_MAP_WIDTH;
    const dy = (offsetY / rect.height) * VIRTUAL_MAP_HEIGHT;

    pendingPointRef.current = worldToLatLng(
      dragRef.current.center.x - dx,
      dragRef.current.center.y - dy,
      zoom
    );

    if (frameRef.current) return;
    frameRef.current = window.requestAnimationFrame(() => {
      frameRef.current = null;
      setDragOffset({ x: offsetX, y: offsetY });
    });
  };

  const stopDragging = (event) => {
    if (!isDragging) return;
    if (event?.currentTarget?.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (frameRef.current) {
      window.cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    }
    if (pendingPointRef.current) {
      updatePoint(pendingPointRef.current);
    }
    pendingPointRef.current = null;
    setIsDragging(false);
    setDragOffset({ x: 0, y: 0 });
    dragRef.current = null;
  };

  const handleWheel = (event) => {
    if (disabled) return;
    event.preventDefault();
    changeZoom(event.deltaY > 0 ? -1 : 1);
  };

  return (
    <section className="prayer-location" aria-label={TEXT.chooseApproximateLocation}>
      <div className="prayer-location__header">
        <div>
          <strong>{TEXT.approximateLocation}</strong>
          <p>{TEXT.dragHint}</p>
        </div>
      </div>

      <PrayerCountryPicker country={selectedCountry} onSelect={handleCountryChange} disabled={disabled} />

      <details
        className="prayer-location__precision-map"
        onToggle={(event) => setShowPrecisionMap(event.currentTarget.open)}
      >
        <summary>在地圖上調整大致位置</summary>
        {mapView ? (
          <div className="prayer-location__map-wrap">
          <button
            type="button"
            className={`prayer-location__map${isDragging ? " is-dragging" : ""}`}
            disabled={disabled}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={stopDragging}
            onPointerCancel={stopDragging}
            onLostPointerCapture={stopDragging}
            onWheel={handleWheel}
            aria-label={TEXT.dragMapAria}
          >
            <span
              className="prayer-location__tiles"
              aria-hidden="true"
              style={{
                transform: `translate3d(${dragOffset.x}px, ${dragOffset.y}px, 0)`,
              }}
            >
              {mapView.tiles.map((tile) => (
                <img
                  key={tile.key}
                  src={tile.src}
                  alt=""
                  draggable={false}
                  style={{
                    left: `${tile.left}%`,
                    top: `${tile.top}%`,
                    width: `${tile.width}%`,
                    height: `${tile.height}%`,
                  }}
                />
              ))}
            </span>
            <span className="prayer-location__pin" aria-hidden="true" />
            <span className="prayer-location__attribution" aria-hidden="true">
              OpenStreetMap
            </span>
          </button>

          <div className="prayer-location__zoom" aria-label={TEXT.zoomControls}>
            <button
              type="button"
              onClick={() => changeZoom(1)}
              disabled={disabled || zoom >= MAX_ZOOM}
            >
              +
            </button>
            <button
              type="button"
              onClick={() => changeZoom(-1)}
              disabled={disabled || zoom <= MIN_ZOOM}
            >
              -
            </button>
          </div>
          </div>
        ) : null}
      </details>

      <style jsx>{`
        .prayer-location {
          display: grid;
          gap: 0.75rem;
          border-radius: 16px;
          border: 1px solid rgba(125, 211, 252, 0.16);
          background: var(--surface-3);
          padding: 0.7rem;
          box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.04);
        }

        .prayer-location__header {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 0.85rem;
        }

        .prayer-location__header strong {
          color: var(--text-1);
          font-size: 1rem;
        }

        .prayer-location__header p {
          margin: 0.2rem 0 0;
          color: var(--text-2);
          font-size: 0.88rem;
          line-height: 1.5;
        }

        .prayer-location__zoom button {
          min-height: 40px;
          border-radius: 11px;
          border: 1px solid rgba(148, 163, 184, 0.3);
          background: var(--surface-2);
          color: var(--text-1);
          cursor: pointer;
          font: inherit;
          font-weight: 800;
          padding: 0 0.85rem;
        }

        .prayer-location__map-wrap {
          position: relative;
        }

        .prayer-location__precision-map {
          border: 1px solid rgba(125, 211, 252, 0.14);
          border-radius: 14px;
          padding: 0.65rem;
          color: var(--text-2);
          background: var(--surface-3);
        }

        .prayer-location__precision-map summary {
          cursor: pointer;
          font-weight: 800;
          min-height: 44px;
          line-height: 44px;
        }

        .prayer-location__precision-map[open] summary {
          margin-bottom: 0.65rem;
        }

        .prayer-location__map {
          position: relative;
          width: 100%;
          aspect-ratio: 1.7;
          overflow: hidden;
          border: 1px solid rgba(56, 189, 248, 0.28);
          border-radius: 16px;
          background:
            radial-gradient(circle at 50% 50%, rgba(14, 165, 233, 0.18), transparent 58%),
            rgba(15, 23, 42, 0.86);
          box-shadow: 0 18px 60px rgba(2, 6, 23, 0.32);
          cursor: grab;
          touch-action: pan-y;
          padding: 0;
        }

        .prayer-location__map.is-dragging {
          cursor: grabbing;
        }

        .prayer-location__tiles {
          position: absolute;
          inset: 0;
          z-index: 1;
          opacity: 0.9;
          will-change: transform;
          transform-origin: center;
        }

        .prayer-location__map::after {
          content: "";
          position: absolute;
          inset: 0;
          pointer-events: none;
          z-index: 2;
          background:
            radial-gradient(circle at 50% 50%, transparent 0 42%, rgba(2, 6, 23, 0.2) 100%),
            linear-gradient(0deg, rgba(2, 6, 23, 0.18), transparent 38%);
        }

        .prayer-location__tiles img {
          position: absolute;
          object-fit: cover;
          user-select: none;
          -webkit-user-drag: none;
          backface-visibility: hidden;
        }

        .prayer-location__pin {
          position: absolute;
          z-index: 3;
          left: 50%;
          top: 50%;
          width: 22px;
          height: 22px;
          border-radius: 50%;
          background: #f8fafc;
          box-shadow:
            0 0 0 5px rgba(14, 165, 233, 0.35),
            0 0 28px rgba(125, 211, 252, 0.78);
          transform: translate(-50%, -50%);
          pointer-events: none;
        }

        .prayer-location__pin::after {
          content: "";
          position: absolute;
          left: 50%;
          top: 50%;
          width: 38px;
          height: 38px;
          border: 1px solid rgba(248, 250, 252, 0.72);
          border-radius: 50%;
          transform: translate(-50%, -50%);
        }

        .prayer-location__zoom {
          position: absolute;
          right: 0.6rem;
          top: 0.6rem;
          z-index: 3;
          display: grid;
          gap: 0.35rem;
        }

        .prayer-location__zoom button {
          width: 40px;
          padding: 0;
          font-size: 1.15rem;
        }

        .prayer-location__zoom button:disabled {
          cursor: not-allowed;
          opacity: 0.55;
        }

        .prayer-location__attribution {
          position: absolute;
          z-index: 3;
          right: 0.45rem;
          bottom: 0.35rem;
          border-radius: 999px;
          background: var(--surface-2);
          color: var(--text-2);
          font-size: 0.68rem;
          line-height: 1;
          padding: 0.25rem 0.42rem;
          pointer-events: none;
        }

        @media (max-width: 520px) {
          .prayer-location__map {
            aspect-ratio: 1.32;
          }
        }
      `}</style>
    </section>
  );
}
