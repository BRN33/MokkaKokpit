import {ChevronDown, ChevronUp, ExternalLink, GripVertical, Navigation, Phone, Plus, Trash2} from 'lucide-react';
import React, {useState} from 'react';
import {MOKKA_IMAGES} from '../data/defaults';
import {QuickContact, SavedDestination} from '../types';

interface RoutesViewProps {
  destinations: SavedDestination[];
  contacts: QuickContact[];
  onAddDestination: (dest: Omit<SavedDestination, 'id'>) => void;
  onDeleteDestination: (id: string) => void;
  onReorderDestinations: (next: SavedDestination[]) => void;
  onAddContact: (contact: Omit<QuickContact, 'id'>) => void;
  onDeleteContact: (id: string) => void;
  onReorderContacts: (next: QuickContact[]) => void;
}

const DEST_LABELS: Record<SavedDestination['category'], string> = {
  ev: 'Ev',
  is: 'İş',
  servis: 'Servis',
  favori: 'Favori',
};

function moveItem<T>(list: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) {
    return list;
  }
  const copy = [...list];
  const [moved] = copy.splice(from, 1);
  copy.splice(to, 0, moved);
  return copy;
}

export const RoutesView: React.FC<RoutesViewProps> = ({
  destinations,
  contacts,
  onAddDestination,
  onDeleteDestination,
  onReorderDestinations,
  onAddContact,
  onDeleteContact,
  onReorderContacts,
}) => {
  const [destName, setDestName] = useState('');
  const [destAddress, setDestAddress] = useState('');
  const [destCategory, setDestCategory] = useState<SavedDestination['category']>('favori');

  const [contactName, setContactName] = useState('');
  const [contactRole, setContactRole] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [imgFailed, setImgFailed] = useState(false);

  // Touch & pointer drag state for destinations
  const [dragDestIdx, setDragDestIdx] = useState<number | null>(null);
  // Touch & pointer drag state for contacts
  const [dragContactIdx, setDragContactIdx] = useState<number | null>(null);

  const handleDestSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!destName.trim() || !destAddress.trim()) return;
    onAddDestination({
      name: destName.trim(),
      address: destAddress.trim(),
      category: destCategory,
    });
    setDestName('');
    setDestAddress('');
  };

  const handleContactSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!contactName.trim() || !contactPhone.trim()) return;
    onAddContact({
      name: contactName.trim(),
      role: contactRole.trim() || 'Hızlı Arama',
      phone: contactPhone.trim(),
    });
    setContactName('');
    setContactRole('');
    setContactPhone('');
  };

  const handlePointerDragMove = <T,>(
    e: React.PointerEvent<HTMLButtonElement>,
    activeIdx: number | null,
    attrName: string,
    list: T[],
    onReorder: (next: T[]) => void,
    setActive: (idx: number | null) => void,
  ) => {
    if (activeIdx === null) return;
    const hit = document.elementFromPoint(e.clientX, e.clientY);
    const row = hit?.closest(`[${attrName}]`);
    if (!row) return;
    const targetIdx = Number(row.getAttribute(attrName));
    if (Number.isInteger(targetIdx) && targetIdx !== activeIdx && targetIdx >= 0 && targetIdx < list.length) {
      onReorder(moveItem(list, activeIdx, targetIdx));
      setActive(targetIdx);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Split Banner */}
      <section className="grid grid-cols-1 gap-4 md:grid-cols-12 items-stretch">
        <div className="md:col-span-7 flex flex-col justify-center rounded-2xl border border-white/[0.08] bg-[#121419] p-4 sm:p-5">
          <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#F1F3F5]">
            Kayıtlı Rotalar ve Hızlı Arama
          </h1>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-[#9AA4B2]">
            Sık gittiğiniz adresleri tek dokunuşla Google Haritalar veya Waze üzerinden başlatın. Satırların solundaki tutamaçtan sürükleyerek veya oklarla sırasını değiştirebilirsiniz.
          </p>
        </div>
        <div className="md:col-span-5 relative overflow-hidden rounded-2xl border border-white/[0.08] bg-[#121419] min-h-[140px]">
          {!imgFailed && (
            <img
              src={MOKKA_IMAGES.routeNight}
              alt="Akşam sürüşü şehir bulvarı"
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="absolute inset-0 h-full w-full object-cover"
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[#090A0D]/85 via-[#090A0D]/25 to-transparent" />
          <p className="absolute bottom-4 left-5 right-5 text-xs font-medium text-[#F1F3F5]">
            Sürükle-bırak ile sıralanır · Çevrimdışı kaydedilir
          </p>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-12 items-start">
        {/* Saved Destinations */}
        <div className="md:col-span-7 space-y-4">
          <div className="rounded-2xl border border-white/[0.08] bg-[#121419] p-4 sm:p-5">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="font-display text-lg font-semibold text-[#F1F3F5]">Kayıtlı Hedefler</h2>
              <span className="text-xs text-[#9CA3AF]">Sürükle veya oklarla sırala</span>
            </div>
            <ul className="mt-4 divide-y divide-white/[0.06]" data-no-swipe="true">
              {destinations.map((dest, idx) => {
                const encoded = encodeURIComponent(dest.address);
                const gmapsUrl = `https://www.google.com/maps/search/?api=1&query=${encoded}`;
                const wazeUrl = `https://waze.com/ul?q=${encoded}&navigate=yes`;
                const isDragging = dragDestIdx === idx;
                return (
                  <li
                    key={dest.id}
                    data-dest-idx={idx}
                    className={`py-3.5 px-2 -mx-2 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                      isDragging ? 'bg-[#1D212B] ring-1 ring-[#E11D2E]/80' : ''
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <button
                        type="button"
                        data-no-swipe="true"
                        aria-label={`${dest.name} sırasını sürükleyerek değiştir`}
                        onPointerDown={(e) => {
                          e.currentTarget.setPointerCapture(e.pointerId);
                          setDragDestIdx(idx);
                        }}
                        onPointerMove={(e) =>
                          handlePointerDragMove(
                            e,
                            dragDestIdx,
                            'data-dest-idx',
                            destinations,
                            onReorderDestinations,
                            setDragDestIdx,
                          )
                        }
                        onPointerUp={() => setDragDestIdx(null)}
                        onPointerCancel={() => setDragDestIdx(null)}
                        className="inline-flex h-10 w-8 shrink-0 items-center justify-center rounded-lg text-[#6B7280] hover:text-white hover:bg-white/[0.06] cursor-grab active:cursor-grabbing touch-none"
                      >
                        <GripVertical className="h-4 w-4" aria-hidden="true" />
                      </button>

                      <div className="flex flex-col shrink-0">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => onReorderDestinations(moveItem(destinations, idx, idx - 1))}
                          aria-label={`${dest.name} yukarı taşı`}
                          className="inline-flex h-5 w-6 items-center justify-center text-[#9CA3AF] hover:text-white disabled:opacity-25 cursor-pointer disabled:cursor-not-allowed"
                        >
                          <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === destinations.length - 1}
                          onClick={() => onReorderDestinations(moveItem(destinations, idx, idx + 1))}
                          aria-label={`${dest.name} aşağı taşı`}
                          className="inline-flex h-5 w-6 items-center justify-center text-[#9CA3AF] hover:text-white disabled:opacity-25 cursor-pointer disabled:cursor-not-allowed"
                        >
                          <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>

                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#F1F3F5] truncate">{dest.name}</p>
                        <p className="mt-0.5 text-xs text-[#9AA4B2] truncate">
                          {DEST_LABELS[dest.category]}
                          <span className="mx-1.5 text-white/25" aria-hidden="true">·</span>
                          {dest.address}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 pl-14 sm:pl-0">
                      <a
                        href={gmapsUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#E11D2E] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#F43F4E] transition-colors whitespace-nowrap"
                      >
                        <Navigation className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Google</span>
                      </a>
                      <a
                        href={wazeUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-[#F1F3F5] hover:bg-white/[0.1] transition-colors whitespace-nowrap"
                      >
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Waze</span>
                      </a>
                      <button
                        type="button"
                        onClick={() => onDeleteDestination(dest.id)}
                        aria-label="Hedefi sil"
                        className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-[#9AA4B2] hover:bg-white/[0.05] hover:text-[#FCA5A5] cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>

            <form onSubmit={handleDestSubmit} className="mt-5 border-t border-white/[0.06] pt-5 grid grid-cols-1 gap-3 sm:grid-cols-12">
              <input
                type="text"
                required
                value={destName}
                onChange={(e) => setDestName(e.target.value)}
                placeholder="Hedef adı (örn: Ev)"
                className="sm:col-span-4 min-h-[44px] rounded-xl border border-white/10 bg-[#090A0D] px-3 text-sm text-white placeholder:text-[#6B7686] focus:border-[#E11D2E] focus:outline-none"
              />
              <input
                type="text"
                required
                value={destAddress}
                onChange={(e) => setDestAddress(e.target.value)}
                placeholder="Adres veya semt"
                className="sm:col-span-4 min-h-[44px] rounded-xl border border-white/10 bg-[#090A0D] px-3 text-sm text-white placeholder:text-[#6B7686] focus:border-[#E11D2E] focus:outline-none"
              />
              <select
                value={destCategory}
                onChange={(e) => setDestCategory(e.target.value as SavedDestination['category'])}
                className="sm:col-span-2 min-h-[44px] rounded-xl border border-white/10 bg-[#090A0D] px-2 text-sm text-white focus:border-[#E11D2E] focus:outline-none"
              >
                <option value="ev">Ev</option>
                <option value="is">İş</option>
                <option value="servis">Servis</option>
                <option value="favori">Favori</option>
              </select>
              <button
                type="submit"
                className="sm:col-span-2 inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl bg-white/[0.08] px-3 text-sm font-medium text-white hover:bg-white/[0.15] cursor-pointer"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Ekle</span>
              </button>
            </form>
          </div>
        </div>

        {/* Quick Dial Contacts */}
        <div className="md:col-span-5 rounded-2xl border border-white/[0.08] bg-[#121419] p-4 sm:p-5">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="font-display text-lg font-semibold text-[#F1F3F5]">Hızlı Arama Kişileri</h2>
            <span className="text-xs text-[#9CA3AF]">Sürükle / oklar</span>
          </div>
          <ul className="mt-4 space-y-2.5" data-no-swipe="true">
            {contacts.map((contact, idx) => {
              const isDragging = dragContactIdx === idx;
              return (
                <li
                  key={contact.id}
                  data-contact-idx={idx}
                  className={`flex items-center justify-between gap-2 rounded-xl border p-2.5 sm:p-3 transition-colors ${
                    isDragging
                      ? 'border-[#E11D2E]/80 bg-[#1D212B]'
                      : 'border-white/[0.06] bg-[#181B22]'
                  }`}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <button
                      type="button"
                      data-no-swipe="true"
                      aria-label={`${contact.name} sırasını sürükleyerek değiştir`}
                      onPointerDown={(e) => {
                        e.currentTarget.setPointerCapture(e.pointerId);
                        setDragContactIdx(idx);
                      }}
                      onPointerMove={(e) =>
                        handlePointerDragMove(
                          e,
                          dragContactIdx,
                          'data-contact-idx',
                          contacts,
                          onReorderContacts,
                          setDragContactIdx,
                        )
                      }
                      onPointerUp={() => setDragContactIdx(null)}
                      onPointerCancel={() => setDragContactIdx(null)}
                      className="inline-flex h-10 w-7 shrink-0 items-center justify-center rounded-lg text-[#6B7280] hover:text-white hover:bg-white/[0.06] cursor-grab active:cursor-grabbing touch-none"
                    >
                      <GripVertical className="h-4 w-4" aria-hidden="true" />
                    </button>

                    <div className="flex flex-col shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => onReorderContacts(moveItem(contacts, idx, idx - 1))}
                        aria-label={`${contact.name} yukarı taşı`}
                        className="inline-flex h-5 w-5 items-center justify-center text-[#9CA3AF] hover:text-white disabled:opacity-25 cursor-pointer disabled:cursor-not-allowed"
                      >
                        <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === contacts.length - 1}
                        onClick={() => onReorderContacts(moveItem(contacts, idx, idx + 1))}
                        aria-label={`${contact.name} aşağı taşı`}
                        className="inline-flex h-5 w-5 items-center justify-center text-[#9CA3AF] hover:text-white disabled:opacity-25 cursor-pointer disabled:cursor-not-allowed"
                      >
                        <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>

                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#F1F3F5] truncate">{contact.name}</p>
                      <p className="text-xs text-[#9AA4B2] truncate">
                        {contact.role}
                        <span className="mx-1.5 text-white/25" aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{contact.phone}</span>
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <a
                      href={`tel:${contact.phone.replace(/[^\d+*#]/g, '')}`}
                      className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#22C55E] px-3 py-2 text-xs font-semibold text-[#0B0D10] hover:bg-[#16A34A] transition-colors whitespace-nowrap"
                    >
                      <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Ara</span>
                    </a>
                    <button
                      type="button"
                      onClick={() => onDeleteContact(contact.id)}
                      aria-label="Kişiyi sil"
                      className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-[#9AA4B2] hover:bg-white/[0.06] hover:text-[#FCA5A5] cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>

          <form onSubmit={handleContactSubmit} className="mt-5 border-t border-white/[0.06] pt-5 space-y-3">
            <input
              type="text"
              required
              value={contactName}
              onChange={(e) => setContactName(e.target.value)}
              placeholder="Kişi veya servis adı"
              className="w-full min-h-[44px] rounded-xl border border-white/10 bg-[#090A0D] px-3 text-sm text-white placeholder:text-[#6B7686] focus:border-[#E11D2E] focus:outline-none"
            />
            <div className="grid grid-cols-2 gap-3">
              <input
                type="text"
                value={contactRole}
                onChange={(e) => setContactRole(e.target.value)}
                placeholder="Not (örn: Sigorta)"
                className="min-h-[44px] rounded-xl border border-white/10 bg-[#090A0D] px-3 text-sm text-white placeholder:text-[#6B7686] focus:border-[#E11D2E] focus:outline-none"
              />
              <input
                type="tel"
                required
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                placeholder="05XX..."
                className="min-h-[44px] rounded-xl border border-white/10 bg-[#090A0D] px-3 font-mono text-sm text-white placeholder:text-[#6B7686] focus:border-[#E11D2E] focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="w-full inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-white/[0.08] px-4 text-sm font-medium text-white hover:bg-white/[0.15] cursor-pointer"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Kişi Ekle</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
