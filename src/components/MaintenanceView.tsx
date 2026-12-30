import {CheckCircle2, Circle, Plus, Save, Trash2} from 'lucide-react';
import React, {useMemo, useState} from 'react';
import {MaintenanceCategory, MaintenanceItem, PowertrainType, VehicleProfile} from '../types';

interface MaintenanceViewProps {
  profile: VehicleProfile;
  items: MaintenanceItem[];
  onSaveProfile: (profile: VehicleProfile) => void;
  onAddItem: (item: Omit<MaintenanceItem, 'id' | 'completed'>) => void;
  onToggleItem: (id: string) => void;
  onDeleteItem: (id: string) => void;
}

const CATEGORY_LABELS: Record<MaintenanceCategory, string> = {
  periyodik: 'Periyodik Bakım',
  lastik: 'Lastik',
  guvenlik: 'Fren ve Güvenlik',
  evrak: 'Muayene ve Evrak',
};

export const MaintenanceView: React.FC<MaintenanceViewProps> = ({
  profile,
  items,
  onSaveProfile,
  onAddItem,
  onToggleItem,
  onDeleteItem,
}) => {
  const [draft, setDraft] = useState<VehicleProfile>(profile);
  const [profileSavedMsg, setProfileSavedMsg] = useState(false);

  const [filter, setFilter] = useState<'all' | 'pending' | 'done'>('all');
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState<MaintenanceCategory>('periyodik');
  const [newDueDate, setNewDueDate] = useState('');
  const [newIntervalKm, setNewIntervalKm] = useState('');
  const [newNotes, setNewNotes] = useState('');

  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      if (filter === 'pending') return !item.completed;
      if (filter === 'done') return item.completed;
      return true;
    });
  }, [items, filter]);

  const handleProfileSave = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveProfile({
      ...draft,
      odometerKm: Math.max(0, Math.round(Number(draft.odometerKm) || 0)),
      speedLimitAlertKmh: Math.max(30, Math.min(220, Math.round(Number(draft.speedLimitAlertKmh) || 130))),
    });
    setProfileSavedMsg(true);
    window.setTimeout(() => setProfileSavedMsg(false), 2500);
  };

  const handleAddReminder = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    const interval = Number(newIntervalKm);
    onAddItem({
      title: newTitle.trim(),
      category: newCategory,
      dueDate: newDueDate || undefined,
      intervalKm: Number.isFinite(interval) && interval > 0 ? Math.round(interval) : undefined,
      lastDoneKm: Number.isFinite(interval) && interval > 0 ? profile.odometerKm : undefined,
      notes: newNotes.trim(),
    });
    setNewTitle('');
    setNewDueDate('');
    setNewIntervalKm('');
    setNewNotes('');
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#F1F3F5]">
          Araç Profili ve Bakım Planı
        </h1>
        <p className="mt-1 text-sm text-[#9AA4B2]">
          Plaka, kilometre, motor tipi ve 2024 Opel Mokka bakım aralıklarını bu ekrandan güncelleyebilirsiniz.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-12 items-start">
        {/* Editable Vehicle Profile */}
        <form
          onSubmit={handleProfileSave}
          className="md:col-span-5 rounded-2xl border border-white/[0.08] bg-[#121419] p-4 sm:p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-lg font-semibold text-[#F1F3F5]">Araç Bilgileri</h2>
            {profileSavedMsg && (
              <span className="text-xs font-medium text-[#22C55E]">Kaydedildi</span>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1.5 col-span-2 sm:col-span-1">
              <span className="text-xs text-[#9AA4B2]">Model</span>
              <input
                type="text"
                value={draft.model}
                onChange={(e) => setDraft({...draft, model: e.target.value})}
                className="w-full min-h-[44px] rounded-xl border border-white/10 bg-[#090A0D] px-3 text-sm text-white focus:border-[#E11D2E] focus:outline-none"
              />
            </label>
            <label className="block space-y-1.5 col-span-2 sm:col-span-1">
              <span className="text-xs text-[#9AA4B2]">Donanım / Motor</span>
              <input
                type="text"
                value={draft.trim}
                onChange={(e) => setDraft({...draft, trim: e.target.value})}
                className="w-full min-h-[44px] rounded-xl border border-white/10 bg-[#090A0D] px-3 text-sm text-white focus:border-[#E11D2E] focus:outline-none"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1.5">
              <span className="text-xs text-[#9AA4B2]">Plaka</span>
              <input
                type="text"
                value={draft.plate}
                onChange={(e) => setDraft({...draft, plate: e.target.value.toUpperCase()})}
                className="w-full min-h-[44px] rounded-xl border border-white/10 bg-[#090A0D] px-3 font-mono text-sm text-white focus:border-[#E11D2E] focus:outline-none"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs text-[#9AA4B2]">Yakıt / Enerji Tipi</span>
              <select
                value={draft.powertrain}
                onChange={(e) => setDraft({...draft, powertrain: e.target.value as PowertrainType})}
                className="w-full min-h-[44px] rounded-xl border border-white/10 bg-[#090A0D] px-3 text-sm text-white focus:border-[#E11D2E] focus:outline-none"
              >
                <option value="benzin">Benzin (1.2 Turbo)</option>
                <option value="elektrik">Elektrik (Mokka-e)</option>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1.5">
              <span className="text-xs text-[#9AA4B2]">Güncel Kilometre</span>
              <input
                type="number"
                inputMode="numeric"
                value={draft.odometerKm}
                onChange={(e) => setDraft({...draft, odometerKm: Number(e.target.value)})}
                className="w-full min-h-[44px] rounded-xl border border-white/10 bg-[#090A0D] px-3 font-mono text-sm tabular-nums text-white focus:border-[#E11D2E] focus:outline-none"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs text-[#9AA4B2]">Hız Sınırı Uyarısı (km/sa)</span>
              <input
                type="number"
                inputMode="numeric"
                value={draft.speedLimitAlertKmh}
                onChange={(e) => setDraft({...draft, speedLimitAlertKmh: Number(e.target.value)})}
                className="w-full min-h-[44px] rounded-xl border border-white/10 bg-[#090A0D] px-3 font-mono text-sm tabular-nums text-white focus:border-[#E11D2E] focus:outline-none"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1.5">
              <span className="text-xs text-[#9AA4B2]">Ön Lastik Ref. (bar)</span>
              <input
                type="text"
                value={draft.frontTireBar}
                onChange={(e) => setDraft({...draft, frontTireBar: e.target.value})}
                className="w-full min-h-[44px] rounded-xl border border-white/10 bg-[#090A0D] px-3 font-mono text-sm text-white focus:border-[#E11D2E] focus:outline-none"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs text-[#9AA4B2]">Arka Lastik Ref. (bar)</span>
              <input
                type="text"
                value={draft.rearTireBar}
                onChange={(e) => setDraft({...draft, rearTireBar: e.target.value})}
                className="w-full min-h-[44px] rounded-xl border border-white/10 bg-[#090A0D] px-3 font-mono text-sm text-white focus:border-[#E11D2E] focus:outline-none"
              />
            </label>
          </div>

          <label className="block space-y-1.5">
            <span className="text-xs text-[#9AA4B2]">Renk / Gövde Notu</span>
            <input
              type="text"
              value={draft.color}
              onChange={(e) => setDraft({...draft, color: e.target.value})}
              className="w-full min-h-[44px] rounded-xl border border-white/10 bg-[#090A0D] px-3 text-sm text-white focus:border-[#E11D2E] focus:outline-none"
            />
          </label>

          <button
            type="submit"
            className="w-full inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#E11D2E] px-5 py-3 text-sm font-semibold text-white hover:bg-[#F43F4E] transition-colors cursor-pointer"
          >
            <Save className="h-4 w-4" aria-hidden="true" />
            <span>Profili Kaydet</span>
          </button>
        </form>

        {/* Maintenance Checklist & Add Reminder */}
        <div className="md:col-span-7 space-y-4">
          <div className="rounded-2xl border border-white/[0.08] bg-[#121419] p-6">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.06] pb-4">
              <h2 className="font-display text-lg font-semibold text-[#F1F3F5]">Bakım ve Hatırlatıcılar</h2>
              <div className="flex items-center gap-1 rounded-xl bg-[#090A0D] p-1">
                {([
                  {id: 'all', label: 'Tümü'},
                  {id: 'pending', label: 'Bekleyen'},
                  {id: 'done', label: 'Tamamlanan'},
                ] as const).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilter(tab.id)}
                    className={`min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      filter === tab.id
                        ? 'bg-[#181B22] text-[#FF6B78]'
                        : 'text-[#9AA4B2] hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {filteredItems.length === 0 ? (
              <p className="py-10 text-center text-sm text-[#9AA4B2]">
                Bu filtrede görüntülenecek bakım kaydı bulunmuyor.
              </p>
            ) : (
              <ul className="divide-y divide-white/[0.06]">
                {filteredItems.map((item) => {
                  const remainingKm =
                    item.intervalKm && typeof item.lastDoneKm === 'number'
                      ? item.lastDoneKm + item.intervalKm - profile.odometerKm
                      : null;
                  const daysLeft = item.dueDate
                    ? Math.ceil((new Date(item.dueDate).getTime() - Date.now()) / 86400000)
                    : null;
                  const isOverdue =
                    !item.completed && ((remainingKm !== null && remainingKm < 0) || (daysLeft !== null && daysLeft < 0));

                  return (
                    <li key={item.id} className="flex items-start gap-3 py-4">
                      <button
                        type="button"
                        onClick={() => onToggleItem(item.id)}
                        aria-label={item.completed ? 'Bekleyen olarak işaretle' : 'Tamamlandı olarak işaretle'}
                        className="mt-0.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[#9AA4B2] hover:bg-white/[0.05] cursor-pointer"
                      >
                        {item.completed ? (
                          <CheckCircle2 className="h-5 w-5 text-[#22C55E]" />
                        ) : (
                          <Circle className="h-5 w-5 text-[#6B7686]" />
                        )}
                      </button>

                      <div className="min-w-0 flex-1">
                        <p className={`text-sm font-semibold ${item.completed ? 'line-through text-[#6B7686]' : 'text-[#F1F3F5]'}`}>
                          {item.title}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#9AA4B2]">
                          <span>{CATEGORY_LABELS[item.category]}</span>
                          {remainingKm !== null && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className={`font-mono tabular-nums ${isOverdue ? 'text-[#FF6B78]' : 'text-[#E5E7EB]'}`}>
                                {remainingKm >= 0
                                  ? `${remainingKm.toLocaleString('tr-TR')} km kaldı`
                                  : `${Math.abs(remainingKm).toLocaleString('tr-TR')} km geçti`}
                              </span>
                            </>
                          )}
                          {item.dueDate && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className={`font-mono tabular-nums ${isOverdue ? 'text-[#F87171]' : 'text-[#CBD2DC]'}`}>
                                {item.dueDate}
                              </span>
                            </>
                          )}
                        </div>
                        {item.notes && (
                          <p className="mt-1.5 text-xs leading-relaxed text-[#9AA4B2]">{item.notes}</p>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => onDeleteItem(item.id)}
                        aria-label="Bakım kaydını sil"
                        className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[#9AA4B2] hover:bg-white/[0.05] hover:text-[#FCA5A5] cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <form
            onSubmit={handleAddReminder}
            className="rounded-2xl border border-white/[0.08] bg-[#121419] p-6 space-y-4"
          >
            <h2 className="font-display text-lg font-semibold text-[#F1F3F5]">Yeni Hatırlatıcı Ekle</h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block space-y-1.5 sm:col-span-2">
                <span className="text-xs text-[#9AA4B2]">Başlık</span>
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Örn: Kışlık lastik değişimi"
                  className="w-full min-h-[44px] rounded-xl border border-white/10 bg-[#090A0D] px-3 text-sm text-white placeholder:text-[#6B7686] focus:border-[#E11D2E] focus:outline-none"
                />
              </label>
              <label className="block space-y-1.5">
                <span className="text-xs text-[#9AA4B2]">Kategori</span>
                <select
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value as MaintenanceCategory)}
                  className="w-full min-h-[44px] rounded-xl border border-white/10 bg-[#090A0D] px-3 text-sm text-white focus:border-[#E11D2E] focus:outline-none"
                >
                  <option value="periyodik">Periyodik Bakım</option>
                  <option value="lastik">Lastik</option>
                  <option value="guvenlik">Fren ve Güvenlik</option>
                  <option value="evrak">Muayene ve Evrak</option>
                </select>
              </label>
              <label className="block space-y-1.5">
                <span className="text-xs text-[#9AA4B2]">Hedef Tarih (Opsiyonel)</span>
                <input
                  type="date"
                  value={newDueDate}
                  onChange={(e) => setNewDueDate(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-white/10 bg-[#090A0D] px-3 text-sm text-white focus:border-[#E11D2E] focus:outline-none"
                />
              </label>
              <label className="block space-y-1.5">
                <span className="text-xs text-[#9AA4B2]">Kilometre Aralığı (Opsiyonel)</span>
                <input
                  type="number"
                  inputMode="numeric"
                  value={newIntervalKm}
                  onChange={(e) => setNewIntervalKm(e.target.value)}
                  placeholder="15000"
                  className="w-full min-h-[44px] rounded-xl border border-white/10 bg-[#090A0D] px-3 font-mono text-sm tabular-nums text-white focus:border-[#E11D2E] focus:outline-none"
                />
              </label>
              <label className="block space-y-1.5">
                <span className="text-xs text-[#9AA4B2]">Not (Opsiyonel)</span>
                <input
                  type="text"
                  value={newNotes}
                  onChange={(e) => setNewNotes(e.target.value)}
                  placeholder="Kısa detay"
                  className="w-full min-h-[44px] rounded-xl border border-white/10 bg-[#090A0D] px-3 text-sm text-white placeholder:text-[#6B7686] focus:border-[#E11D2E] focus:outline-none"
                />
              </label>
            </div>
            <button
              type="submit"
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-white/[0.08] px-5 py-2.5 text-sm font-medium text-white hover:bg-white/[0.14] transition-colors cursor-pointer"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Listeye Ekle</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
