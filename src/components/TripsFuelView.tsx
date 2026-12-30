import {ExternalLink, Plus, Trash2} from 'lucide-react';
import React, {useMemo, useState} from 'react';
import {FuelLog, VehicleProfile} from '../types';

interface TripsFuelViewProps {
  profile: VehicleProfile;
  logs: FuelLog[];
  onAddLog: (log: Omit<FuelLog, 'id'>) => void;
  onDeleteLog: (id: string) => void;
  onClearAll: () => void;
}

const FUEL_PRICE_SOURCES = [
  {label: 'OPET', url: 'https://www.opet.com.tr/akaryakit-fiyatlari'},
  {label: 'Petrol Ofisi', url: 'https://www.petrolofisi.com.tr/akaryakit-fiyatlari'},
  {label: 'Shell', url: 'https://www.shell.com.tr/suruculer/shell-yakitlari/akaryakit-pompa-satis-fiyatlari.html'},
  {label: 'EPDK', url: 'https://www.epdk.gov.tr/Detay/Icerik/3-0-104/akaryakit-fiyatlari'},
];

export const TripsFuelView: React.FC<TripsFuelViewProps> = ({
  profile,
  logs,
  onAddLog,
  onDeleteLog,
  onClearAll,
}) => {
  const isElectric = profile.powertrain === 'elektrik';
  const unit = isElectric ? 'kWh' : 'L';
  const avgUnit = isElectric ? 'kWh/100 km' : 'L/100 km';

  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [odometerKm, setOdometerKm] = useState(String(profile.odometerKm));
  const [amount, setAmount] = useState('');
  const [unitPrice, setUnitPrice] = useState('');
  const [totalCost, setTotalCost] = useState('');
  const [station, setStation] = useState('');
  const [fullTank, setFullTank] = useState(true);
  const [showClearConfirm, setShowClearConfirm] = useState(false);

  const sortedAsc = useMemo(
    () => [...logs].sort((a, b) => a.odometerKm - b.odometerKm),
    [logs],
  );

  // Enrich each row with real unit price (TL/L) and interval consumption (L/100 km)
  const enrichedDesc = useMemo(() => {
    const withMetrics = sortedAsc.map((row, idx) => {
      const unitP = row.amount > 0 ? row.totalCost / row.amount : null;
      let segConsumption: number | null = null;
      if (idx > 0 && row.fullTank && sortedAsc[idx - 1].fullTank) {
        const dist = row.odometerKm - sortedAsc[idx - 1].odometerKm;
        if (dist > 0 && row.amount > 0) {
          segConsumption = (row.amount / dist) * 100;
        }
      }
      return {...row, unitPrice: unitP, segConsumption};
    });
    return withMetrics.reverse();
  }, [sortedAsc]);

  const stats = useMemo(() => {
    const totalSpent = logs.reduce((s, l) => s + l.totalCost, 0);
    const totalAmount = logs.reduce((s, l) => s + l.amount, 0);
    const latest = sortedAsc.length > 0 ? sortedAsc[sortedAsc.length - 1] : null;
    const latestUnitPrice = latest && latest.amount > 0 ? latest.totalCost / latest.amount : null;

    if (sortedAsc.length < 2) {
      return {
        totalSpent,
        totalAmount,
        avgConsumption: null,
        costPerKm: null,
        trackedKm: 0,
        latestUnitPrice,
        latestDate: latest?.date ?? null,
      };
    }
    const trackedKm = sortedAsc[sortedAsc.length - 1].odometerKm - sortedAsc[0].odometerKm;
    if (trackedKm <= 0) {
      return {
        totalSpent,
        totalAmount,
        avgConsumption: null,
        costPerKm: null,
        trackedKm: 0,
        latestUnitPrice,
        latestDate: latest?.date ?? null,
      };
    }
    const consumedAfterFirst = sortedAsc.slice(1).reduce((s, l) => s + l.amount, 0);
    const costAfterFirst = sortedAsc.slice(1).reduce((s, l) => s + l.totalCost, 0);
    return {
      totalSpent,
      totalAmount,
      avgConsumption: (consumedAfterFirst / trackedKm) * 100,
      costPerKm: costAfterFirst / trackedKm,
      trackedKm,
      latestUnitPrice,
      latestDate: latest?.date ?? null,
    };
  }, [logs, sortedAsc]);

  const maxCost = useMemo(
    () => Math.max(100, ...sortedAsc.map((l) => l.totalCost)),
    [sortedAsc],
  );

  const handleAmountChange = (val: string) => {
    setAmount(val);
    const amt = Number(val.replace(',', '.'));
    const up = Number(unitPrice.replace(',', '.'));
    if (Number.isFinite(amt) && amt > 0 && Number.isFinite(up) && up > 0) {
      setTotalCost((amt * up).toFixed(2));
    }
  };

  const handleUnitPriceChange = (val: string) => {
    setUnitPrice(val);
    const up = Number(val.replace(',', '.'));
    const amt = Number(amount.replace(',', '.'));
    if (Number.isFinite(amt) && amt > 0 && Number.isFinite(up) && up > 0) {
      setTotalCost((amt * up).toFixed(2));
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const odo = Number(odometerKm);
    const amt = Number(amount.replace(',', '.'));
    const cost = Number(totalCost.replace(',', '.'));
    if (!Number.isFinite(odo) || odo <= 0 || !Number.isFinite(amt) || amt <= 0 || !Number.isFinite(cost) || cost < 0) {
      return;
    }
    onAddLog({
      date,
      odometerKm: Math.round(odo),
      amount: amt,
      totalCost: cost,
      station: station.trim() || (isElectric ? 'Şarj İstasyonu' : 'Akaryakıt İstasyonu'),
      fullTank,
    });
    setAmount('');
    setTotalCost('');
    setStation('');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#F1F3F5]">
            {isElectric ? 'Seyir ve Şarj Günlüğü' : 'Seyir ve Yakıt Günlüğü'}
          </h1>
          <p className="mt-1 text-sm text-[#9AA4B2]">
            {profile.model} için gerçek dolum kayıtlarınızdan hesaplanan tüketim, birim fiyat ve maliyet özeti.
          </p>
        </div>
        {logs.length > 0 && (
          <div className="flex items-center gap-2">
            {showClearConfirm ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    onClearAll();
                    setShowClearConfirm(false);
                  }}
                  className="min-h-[44px] rounded-xl bg-[#EF4444] px-4 py-2 text-xs font-semibold text-white cursor-pointer whitespace-nowrap"
                >
                  Evet, Temizle
                </button>
                <button
                  type="button"
                  onClick={() => setShowClearConfirm(false)}
                  className="min-h-[44px] rounded-xl border border-white/10 px-4 py-2 text-xs text-[#CBD2DC] cursor-pointer whitespace-nowrap"
                >
                  Vazgeç
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setShowClearConfirm(true)}
                className="min-h-[44px] rounded-xl border border-white/10 px-4 py-2 text-xs font-medium text-[#9AA4B2] hover:text-white hover:bg-white/[0.05] transition-colors cursor-pointer whitespace-nowrap"
              >
                Kayıtları Temizle
              </button>
            )}
          </div>
        )}
      </div>

      {/* KPI Summary Row */}
      <section className="grid grid-cols-2 gap-3.5 md:grid-cols-4">
        <div className="rounded-2xl border border-white/[0.08] bg-[#121419] p-5">
          <span className="text-xs text-[#9AA4B2]">Ortalama Tüketim</span>
          <p className="mt-2 font-mono text-2xl sm:text-3xl font-semibold tabular-nums text-[#FF6B78]">
            {stats.avgConsumption !== null ? stats.avgConsumption.toFixed(1) : '—'}
          </p>
          <span className="text-xs text-[#9AA4B2]">{avgUnit}</span>
        </div>
        <div className="rounded-2xl border border-white/[0.08] bg-[#121419] p-5">
          <span className="text-xs text-[#9AA4B2]">Son Birim Fiyat</span>
          <p className="mt-2 font-mono text-2xl sm:text-3xl font-semibold tabular-nums text-[#F1F3F5]">
            {stats.latestUnitPrice !== null ? stats.latestUnitPrice.toFixed(2) : '—'}
          </p>
          <span className="text-xs text-[#9AA4B2]">
            TL / {unit}
            {stats.latestDate ? ` · ${stats.latestDate.slice(5)}` : ''}
          </span>
        </div>
        <div className="rounded-2xl border border-white/[0.08] bg-[#121419] p-5">
          <span className="text-xs text-[#9AA4B2]">Km Başı Maliyet</span>
          <p className="mt-2 font-mono text-2xl sm:text-3xl font-semibold tabular-nums text-[#F1F3F5]">
            {stats.costPerKm !== null ? stats.costPerKm.toFixed(2) : '—'}
          </p>
          <span className="text-xs text-[#9AA4B2]">
            TL / km · {stats.totalSpent.toLocaleString('tr-TR', {maximumFractionDigits: 0})} TL toplam
          </span>
        </div>
        <div className="rounded-2xl border border-white/[0.08] bg-[#121419] p-5">
          <span className="text-xs text-[#9AA4B2]">Takip Edilen Mesafe</span>
          <p className="mt-2 font-mono text-2xl sm:text-3xl font-semibold tabular-nums text-[#F1F3F5]">
            {stats.trackedKm.toLocaleString('tr-TR')}
          </p>
          <span className="text-xs text-[#9AA4B2]">km · {stats.totalAmount.toFixed(1)} {unit}</span>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-12 items-start">
        {/* Add Entry Form */}
        <form
          onSubmit={handleSubmit}
          className="md:col-span-4 rounded-2xl border border-white/[0.08] bg-[#121419] p-4 sm:p-5 space-y-4"
        >
          <h2 className="font-display text-lg font-semibold text-[#F1F3F5]">
            {isElectric ? 'Yeni Şarj Kaydı' : 'Yeni Yakıt Kaydı'}
          </h2>
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1.5">
              <span className="text-xs text-[#9AA4B2]">Tarih</span>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                required
                className="w-full min-h-[44px] rounded-xl border border-white/10 bg-[#090A0D] px-3 text-sm text-white focus:border-[#E11D2E] focus:outline-none"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs text-[#9AA4B2]">Kilometre</span>
              <input
                type="number"
                inputMode="numeric"
                value={odometerKm}
                onChange={(e) => setOdometerKm(e.target.value)}
                required
                min="1"
                placeholder="18500"
                className="w-full min-h-[44px] rounded-xl border border-white/10 bg-[#090A0D] px-3 font-mono text-sm tabular-nums text-white focus:border-[#E11D2E] focus:outline-none"
              />
            </label>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1.5">
              <span className="text-xs text-[#9AA4B2]">Miktar ({unit})</span>
              <input
                type="number"
                inputMode="decimal"
                step="0.01"
                value={amount}
                onChange={(e) => handleAmountChange(e.target.value)}
                required
                min="0.1"
                placeholder={isElectric ? '42.5' : '35.0'}
                className="w-full min-h-[44px] rounded-xl border border-white/10 bg-[#090A0D] px-3 font-mono text-sm tabular-nums text-white focus:border-[#E11D2E] focus:outline-none"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs text-[#9AA4B2]">Birim Fiyat (TL/{unit})</span>
              <input
                type="number"
                inputMode="decimal"
                step="0.01"
                value={unitPrice}
                onChange={(e) => handleUnitPriceChange(e.target.value)}
                min="0"
                placeholder={isElectric ? '9.50' : '46.00'}
                className="w-full min-h-[44px] rounded-xl border border-white/10 bg-[#090A0D] px-3 font-mono text-sm tabular-nums text-white placeholder:text-[#6B7686] focus:border-[#E11D2E] focus:outline-none"
              />
            </label>
          </div>
          <label className="block space-y-1.5">
            <span className="text-xs text-[#9AA4B2]">Toplam Tutar (TL)</span>
            <input
              type="number"
              inputMode="decimal"
              step="0.01"
              value={totalCost}
              onChange={(e) => setTotalCost(e.target.value)}
              required
              min="0"
              placeholder="Miktar × Birim fiyattan otomatik hesaplanır"
              className="w-full min-h-[44px] rounded-xl border border-white/10 bg-[#090A0D] px-3 font-mono text-sm tabular-nums text-white focus:border-[#E11D2E] focus:outline-none"
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-xs text-[#9AA4B2]">İstasyon / Konum</span>
            <input
              type="text"
              value={station}
              onChange={(e) => setStation(e.target.value)}
              placeholder={isElectric ? 'Örn: Trugo / ZES' : 'Örn: OPET Beşiktaş'}
              className="w-full min-h-[44px] rounded-xl border border-white/10 bg-[#090A0D] px-3 text-sm text-white placeholder:text-[#6B7686] focus:border-[#E11D2E] focus:outline-none"
            />
          </label>
          <label className="flex min-h-[44px] items-center gap-3 text-sm text-[#CBD2DC] cursor-pointer">
            <input
              type="checkbox"
              checked={fullTank}
              onChange={(e) => setFullTank(e.target.checked)}
              className="h-4 w-4 accent-[#E11D2E]"
            />
            <span>{isElectric ? 'Tam şarj (%100)' : 'Depo tam doldu'}</span>
          </label>
          <button
            type="submit"
            className="w-full inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#E11D2E] px-5 py-3 text-sm font-semibold text-white hover:bg-[#F43F4E] transition-colors cursor-pointer"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Kayıt Ekle</span>
          </button>
        </form>

        {/* Pump Price Sources, Chart & Table */}
        <div className="md:col-span-8 space-y-4">
          {/* Official Live Fuel Price Lookup */}
          {!isElectric && (
            <div className="rounded-2xl border border-white/[0.08] bg-[#121419] p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-base font-semibold text-[#F1F3F5]">
                  Güncel Pompa Fiyatları (Resmi Kaynaklar)
                </h2>
                <span className="text-xs text-[#9CA3AF]">İl/ilçe bazlı canlı liste</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {FUEL_PRICE_SOURCES.map((src) => (
                  <a
                    key={src.label}
                    href={src.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/12 bg-[#181B22] px-3.5 py-2 text-xs font-medium text-[#F4F5F7] hover:border-[#E11D2E]/60 hover:text-white transition-colors whitespace-nowrap"
                  >
                    <span>{src.label}</span>
                    <ExternalLink className="h-3.5 w-3.5 text-[#E11D2E]" aria-hidden="true" />
                  </a>
                ))}
              </div>
              <p className="text-xs leading-relaxed text-[#9CA3AF]">
                EPDK ve akaryakıt dağıtıcılarının anahtarsız herkese açık canlı JSON servisi bulunmadığından otomatik fiyat çekimi güvenlik nedeniyle yapılmaz; yukarıdaki resmi sayfalardan şehrinizin güncel fiyatını görüp sol forma girebilirsiniz.
              </p>
            </div>
          )}

          {sortedAsc.length > 0 && (
            <div className="rounded-2xl border border-white/[0.08] bg-[#121419] p-6">
              <div className="flex items-baseline justify-between gap-4">
                <h2 className="font-display text-lg font-semibold text-[#F1F3F5]">Harcama Geçmişi</h2>
                <span className="text-xs text-[#9AA4B2]">Son {Math.min(8, sortedAsc.length)} dolum (TL)</span>
              </div>
              <div className="mt-5 flex h-36 items-end gap-3">
                {sortedAsc.slice(-8).map((entry) => {
                  const pct = Math.max(8, Math.round((entry.totalCost / maxCost) * 100));
                  return (
                    <div key={entry.id} className="flex-1 flex flex-col items-center gap-2 min-w-0">
                      <span className="font-mono text-[11px] tabular-nums text-[#CBD2DC] truncate">
                        {Math.round(entry.totalCost)}
                      </span>
                      <div className="w-full flex items-end h-24 rounded-t-md bg-white/[0.04]">
                        <div
                          className="w-full rounded-t-md bg-[#E11D2E]"
                          style={{height: `${pct}%`}}
                        />
                      </div>
                      <span className="font-mono text-[11px] tabular-nums text-[#9AA4B2] truncate">
                        {entry.date.slice(5)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="rounded-2xl border border-white/[0.08] bg-[#121419] overflow-hidden">
            <div className="px-6 py-4 border-b border-white/[0.06]">
              <h2 className="font-display text-lg font-semibold text-[#F1F3F5]">Kayıt Tablosu</h2>
            </div>

            {enrichedDesc.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <p className="text-sm text-[#CBD2DC]">Henüz kayıtlı dolum verisi bulunmuyor.</p>
                <p className="mt-1 text-xs text-[#9AA4B2]">
                  Sol paneldeki formu doldurarak tüketim ve maliyet takibine başlayabilirsiniz.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto" data-no-swipe="true">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-white/[0.06] text-left text-xs text-[#9AA4B2]">
                      <th className="px-5 py-3 font-medium">Tarih</th>
                      <th className="px-3 py-3 font-medium">İstasyon</th>
                      <th className="px-3 py-3 font-medium text-right">Kilometre</th>
                      <th className="px-3 py-3 font-medium text-right">Miktar</th>
                      <th className="px-3 py-3 font-medium text-right">Birim Fiyat</th>
                      <th className="px-3 py-3 font-medium text-right">Tüketim</th>
                      <th className="px-3 py-3 font-medium text-right">Tutar</th>
                      <th className="px-3 py-3 font-medium text-right w-12">Sil</th>
                    </tr>
                  </thead>
                  <tbody>
                    {enrichedDesc.map((row) => (
                      <tr
                        key={row.id}
                        className="border-b border-white/[0.04] last:border-b-0 hover:bg-white/[0.02] transition-colors"
                      >
                        <td className="px-5 py-3.5 font-mono text-xs tabular-nums text-[#CBD2DC] whitespace-nowrap">
                          {row.date}
                        </td>
                        <td className="px-3 py-3.5 text-[#F1F3F5] max-w-[180px] truncate">
                          {row.station}
                          {!row.fullTank && (
                            <span className="ml-1.5 text-xs text-[#9AA4B2]">(Kısmi)</span>
                          )}
                        </td>
                        <td className="px-3 py-3.5 text-right font-mono tabular-nums text-[#CBD2DC] whitespace-nowrap">
                          {row.odometerKm.toLocaleString('tr-TR')} km
                        </td>
                        <td className="px-3 py-3.5 text-right font-mono tabular-nums text-[#CBD2DC] whitespace-nowrap">
                          {row.amount.toFixed(1)} {unit}
                        </td>
                        <td className="px-3 py-3.5 text-right font-mono tabular-nums text-[#FF6B78] whitespace-nowrap">
                          {row.unitPrice !== null ? `${row.unitPrice.toFixed(2)} TL` : '—'}
                        </td>
                        <td className="px-3 py-3.5 text-right font-mono tabular-nums text-[#CBD2DC] whitespace-nowrap">
                          {row.segConsumption !== null ? `${row.segConsumption.toFixed(1)} ${unit === 'L' ? 'L' : 'kWh'}` : '—'}
                        </td>
                        <td className="px-3 py-3.5 text-right font-mono tabular-nums font-medium text-[#F1F3F5] whitespace-nowrap">
                          {row.totalCost.toLocaleString('tr-TR')} TL
                        </td>
                        <td className="px-3 py-3.5 text-right">
                          <button
                            type="button"
                            onClick={() => onDeleteLog(row.id)}
                            aria-label="Kaydı sil"
                            className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-[#9AA4B2] hover:bg-white/[0.06] hover:text-[#FCA5A5] cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
