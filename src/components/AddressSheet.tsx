import { useMemo, useState, type FormEvent } from 'react';
import { MapPin, X } from 'lucide-react';
import { IMAGES } from '../data/seed';
import {
  BLOCK_PICKER_OPTIONS,
  FLOOR_PICKER_OPTIONS,
  getDoorPickerOptions,
} from '../lib/addressOptions';
import {
  KOLLURU_BLOCKS,
  KOLLURU_FLOORS,
  formatFloorDoor,
  parseFloorDoor,
  validateKolluruAddress,
} from '../lib/economics';
import { playClickTick } from '../lib/audio';
import { resolveAssetUrl } from '../lib/imageUpload';
import { useScrollLock } from '../lib/useScrollLock';
import type { Dictionary } from '../lib/i18n';
import type { ComplexId } from '../types/schema';
import { SearchableNumberPicker } from './SearchableNumberPicker';

interface AddressSheetProps {
  dict: Dictionary;
  initialComplex: ComplexId;
  initialBlock: string;
  initialFlat: string;
  initialInside: boolean;
  onSave: (complex: ComplexId, block: string, flat: string, inside: boolean) => void;
  onClose: () => void;
}

/**
 * Half-screen bottom sheet for Kolluru Double Bedroom (Complex 1–3) address entry:
 * Searchable Blocks 1 to 118, Floor (Ground to 11), and Door number.
 * Shown once after sign-in until saved; never re-prompts once saved.
 */
export function AddressSheet({
  dict,
  initialComplex,
  initialBlock,
  initialFlat,
  initialInside,
  onSave,
  onClose,
}: AddressSheetProps) {
  useScrollLock(true);
  const initialBlockValid = KOLLURU_BLOCKS.includes(initialBlock) ? initialBlock : 'Block 1';
  const parsed = parseFloorDoor(initialFlat);

  const [complex, setComplex] = useState<ComplexId>(initialComplex);
  const [block, setBlock] = useState(initialBlockValid);
  const [floor, setFloor] = useState(KOLLURU_FLOORS.includes(parsed.floor) ? parsed.floor : 'Ground');
  const [door, setDoor] = useState(parsed.door);
  const [inside, setInside] = useState(initialInside);
  const [error, setError] = useState<string | null>(null);

  const doorOptions = useMemo(() => getDoorPickerOptions(floor), [floor]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    playClickTick();
    const combinedFlat = formatFloorDoor(floor, door);
    const check = validateKolluruAddress(complex, block, combinedFlat, inside);
    if (!check.valid) {
      setError(check.error || 'Select Block 1–118 and enter your floor & door number.');
      return;
    }
    setError(null);
    onSave(complex, block, combinedFlat, inside);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center"
      role="dialog"
      aria-modal="true"
      aria-label="Select delivery address"
    >
      <div
        className="absolute inset-0 backdrop-blur-xs"
        style={{ backgroundColor: 'var(--kk-backdrop)' }}
        onClick={onClose}
      />

      <div
        className="relative z-10 w-full sm:max-w-lg max-h-[88vh] overflow-y-auto p-6 pb-safe rounded-t-3xl kk-sheet-in flex flex-col justify-between gap-4"
        style={{
          backgroundColor: 'var(--kk-surface)',
          border: '1px solid var(--kk-border)',
          borderBottom: 'none',
          boxShadow: 'var(--kk-shadow)',
        }}
      >
        <div className="space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold flex items-center gap-2" style={{ color: 'var(--kk-ink)' }}>
                <MapPin size={18} style={{ color: inside ? 'var(--kk-primary)' : 'var(--kk-status-red)' }} aria-hidden="true" />
                <span>{dict.deliveryComplexLabel}</span>
              </h2>
              <p className="text-xs mt-1" style={{ color: 'var(--kk-ink-muted)' }}>
                Kollur Double Bedroom (Complex 1–3) · Blocks 1 to 118 with floor & door number.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                playClickTick();
                onClose();
              }}
              aria-label={dict.close}
              className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 cursor-pointer kk-morph-btn"
              style={{ backgroundColor: 'var(--kk-surface-muted)', color: 'var(--kk-ink)' }}
            >
              <X size={16} />
            </button>
          </div>

          <div
            key={inside && !error ? 'inside' : `outside-${error || 'no'}`}
            className={`kk-sticker-pop flex flex-col items-center gap-1.5 rounded-2xl py-2 px-3 ${
              inside && !error ? '' : 'border kk-error-shake'
            }`}
            style={{
              backgroundColor: inside && !error ? 'transparent' : 'var(--kk-status-red-soft)',
              borderColor: inside && !error ? 'transparent' : 'var(--kk-status-red)',
            }}
          >
            <div className="kk-sticker-plate">
              <img
                src={resolveAssetUrl(inside && !error ? IMAGES.artDelivery : IMAGES.artCatUnserviceable)}
                alt={
                  inside && !error
                    ? 'Cozy apartment building with smiling delivery scooter'
                    : 'Apologetic cat sitting beside an empty parcel box'
                }
                className="h-28 sm:h-32 w-auto object-contain kk-sticker"
              />
            </div>
            {(!inside || error) && (
              <p
                className="text-center text-xs font-semibold leading-snug px-2 pb-1"
                style={{ color: 'var(--kk-status-red)' }}
              >
                {error || 'Sorry! We only deliver inside Kollur Double Bedroom (Complex 1–3, Blocks 1 to 118).'}
              </p>
            )}
          </div>

          <form id="address-sheet-form" onSubmit={handleSubmit} className="space-y-4">
            <div
              className="grid grid-cols-3 gap-2 p-1.5 rounded-2xl"
              style={{
                backgroundColor: 'var(--kk-canvas)',
                border: '1px solid var(--kk-border)',
              }}
            >
              {([1, 2, 3] as ComplexId[]).map((cid) => {
                const active = complex === cid;
                return (
                  <button
                    key={cid}
                    type="button"
                    onClick={() => {
                      playClickTick();
                      setComplex(cid);
                    }}
                    className="py-2.5 text-xs font-semibold rounded-xl cursor-pointer kk-morph-btn"
                    style={{
                      backgroundColor: active ? 'var(--kk-primary)' : 'var(--kk-surface)',
                      color: active ? 'var(--kk-primary-contrast)' : 'var(--kk-ink)',
                      border: `1px solid ${active ? 'var(--kk-primary)' : 'var(--kk-border)'}`,
                    }}
                  >
                    <span dir="ltr">Complex {cid}</span>
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label
                  htmlFor="sheet-block"
                  className="block text-xs font-medium mb-1.5"
                  style={{ color: 'var(--kk-ink-muted)' }}
                >
                  1. Block (1–118)
                </label>
                <SearchableNumberPicker
                  id="sheet-block"
                  label="Block"
                  value={block}
                  options={BLOCK_PICKER_OPTIONS}
                  placeholder="Block"
                  searchPlaceholder="Type 1–118..."
                  disabled={!inside}
                  onChange={(val) => {
                    setBlock(val);
                    if (error) setError(null);
                  }}
                />
              </div>

              <div>
                <label
                  htmlFor="sheet-floor"
                  className="block text-xs font-medium mb-1.5"
                  style={{ color: 'var(--kk-ink-muted)' }}
                >
                  2. Floor
                </label>
                <SearchableNumberPicker
                  id="sheet-floor"
                  label="Floor"
                  value={floor}
                  options={FLOOR_PICKER_OPTIONS}
                  placeholder="Floor"
                  searchPlaceholder="Type 0–11..."
                  disabled={!inside}
                  onChange={(val) => {
                    setFloor(val);
                    if (error) setError(null);
                  }}
                />
              </div>

              <div>
                <label
                  htmlFor="sheet-door"
                  className="block text-xs font-medium mb-1.5"
                  style={{ color: 'var(--kk-ink-muted)' }}
                >
                  3. Door no.
                </label>
                <SearchableNumberPicker
                  id="sheet-door"
                  label="Door no."
                  value={door}
                  options={doorOptions}
                  placeholder="Door"
                  searchPlaceholder={floor === 'Ground' ? 'e.g. G02' : `e.g. ${floor}02`}
                  disabled={!inside}
                  allowCustomValue
                  customPrefix="Door "
                  onChange={(val) => {
                    setDoor(val);
                    if (error) setError(null);
                  }}
                />
              </div>
            </div>

            <div
              className="px-3.5 py-2.5 rounded-xl text-xs flex flex-wrap items-center justify-between gap-2"
              style={{
                backgroundColor: 'var(--kk-canvas)',
                border: '1px solid var(--kk-border)',
                color: 'var(--kk-ink-muted)',
              }}
            >
              <span>Delivery address:</span>
              <span dir="ltr" className="font-semibold tabular-nums" style={{ color: 'var(--kk-ink)' }}>
                C{complex} · {block} · {floor === 'Ground' ? 'Ground Floor' : `Floor ${floor}`}
                {door.trim() ? ` · Door ${door.trim()}` : ' · Select door'}
              </span>
            </div>

            <label
              className="flex items-center gap-2 text-xs font-medium cursor-pointer select-none"
              style={{ color: inside ? 'var(--kk-ink-muted)' : 'var(--kk-status-red)' }}
            >
              <input
                type="checkbox"
                checked={inside}
                onChange={(e) => {
                  setInside(e.target.checked);
                  if (error) setError(null);
                }}
                className="w-4 h-4 rounded shrink-0 cursor-pointer"
                style={{ accentColor: 'var(--kk-primary)' }}
              />
              <span>Confirm this is inside Kollur Double Bedroom (2BHK)</span>
            </label>
          </form>
        </div>

        <button
          form="address-sheet-form"
          type="submit"
          className="w-full py-3.5 text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer kk-morph-btn"
          style={{
            backgroundColor: 'var(--kk-primary)',
            color: 'var(--kk-primary-contrast)',
          }}
        >
          <MapPin size={16} aria-hidden="true" />
          <span>{dict.save} Address</span>
        </button>
      </div>
    </div>
  );
}
