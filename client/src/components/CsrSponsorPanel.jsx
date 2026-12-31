import { useEffect, useState } from 'react';
import { getCsrImpact } from '../api/client.js';

function formatInr(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return '0';
  return num.toLocaleString('en-IN', { maximumFractionDigits: 2 });
}

export default function CsrSponsorPanel() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    getCsrImpact()
      .then((d) => {
        if (!cancelled) setData(d);
      })
      .catch((err) => {
        if (!cancelled) setError(err.message);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (error) {
    return (
      <div role="alert" className="rounded-2xl border-2 border-red-600 bg-red-50 p-4 text-red-700">
        Unable to load CSR sponsor panel: {error}
      </div>
    );
  }

  if (!data) {
    return (
      <section className="rounded-2xl border border-gray-200 p-4">
        <p className="text-gray-600">Loading CSR sponsor panel…</p>
      </section>
    );
  }

  const totalCsr = Number(data.total_csr_coverage) || 0;
  const totalDonor = Number(data.total_donor_contribution) || 0;
  const totalFunding = Number(data.total_funding) || 0;
  const mealsSponsored = Number(data.meals_sponsored) || 0;
  const sponsoredDeliveries = Number(data.sponsored_deliveries) || 0;
  const effectiveCostPerMeal = Number(data.effective_cost_per_meal) || 0;
  const csrCostPerMeal = Number(data.csr_cost_per_meal) || 0;
  const csrSharePct = Number(data.csr_share_pct) || 0;
  const donorSharePct = Number(data.donor_share_pct) || 0;
  const sponsors = Array.isArray(data.sponsors) ? data.sponsors : [];

  return (
    <section aria-labelledby="csr-panel-heading" className="space-y-4 rounded-2xl border border-gray-200 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 id="csr-panel-heading" className="text-lg font-bold">
            CSR Sponsor Panel
          </h2>
          <p className="text-sm text-gray-600">
            Logistics-gap funding across {sponsoredDeliveries} sponsored{' '}
            {sponsoredDeliveries === 1 ? 'delivery' : 'deliveries'}
          </p>
        </div>
        <span className="rounded-lg border-2 border-green-600 bg-green-50 px-3 py-1 text-sm font-semibold text-green-700">
          Receiver paid: ₹0 guaranteed
        </span>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="rounded-xl bg-gray-50 p-3">
          <p className="text-sm text-gray-600">CSR Impact Ratio</p>
          <p className="text-xl font-bold text-green-700">
            ₹{formatInr(totalCsr)} → {mealsSponsored} {mealsSponsored === 1 ? 'meal' : 'meals'} saved
          </p>
          <p className="mt-1 text-xs text-gray-600">
            CSR share: ₹{formatInr(csrCostPerMeal)}/meal
          </p>
        </div>

        <div className="rounded-xl bg-gray-50 p-3">
          <p className="text-sm text-gray-600">Cost per Meal Saved</p>
          <p className="text-xl font-bold text-green-700">₹{formatInr(effectiveCostPerMeal)}</p>
          <p className="mt-1 text-xs text-gray-600">
            Total logistics spend: ₹{formatInr(totalFunding)}
          </p>
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap justify-between gap-2 text-sm">
          <span>
            CSR covered: <strong>₹{formatInr(totalCsr)}</strong> ({csrSharePct}%)
          </span>
          <span>
            Donor contributed: <strong>₹{formatInr(totalDonor)}</strong> ({donorSharePct}%)
          </span>
          <span>
            Receiver paid: <strong className="text-green-600">₹0</strong>
          </span>
        </div>

        <div
          role="progressbar"
          aria-label="CSR share of logistics funding"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={csrSharePct}
          className="flex h-3 w-full overflow-hidden rounded-full bg-gray-200"
        >
          <div className="bg-green-600" style={{ width: `${Math.min(100, Math.max(0, csrSharePct))}%` }} />
          <div className="bg-green-300" style={{ width: `${Math.min(100, Math.max(0, donorSharePct))}%` }} />
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-1">
          <p className="font-semibold">Synthetic Sponsor Impact Breakdown</p>
          {data.is_synthetic_breakdown && (
            <span className="text-xs text-gray-500">Illustrative demo pool allocation</span>
          )}
        </div>

        {sponsors.length === 0 ? (
          <p className="text-sm text-gray-600">No sponsor allocations recorded yet.</p>
        ) : (
          <ul className="divide-y divide-gray-200 rounded-xl border border-gray-200">
            {sponsors.map((sponsor) => (
              <li key={sponsor.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
                <div>
                  <p className="font-semibold">{sponsor.name}</p>
                  <p className="text-xs text-gray-600">
                    {sponsor.tier} tier · {sponsor.share_pct}% share
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-bold text-green-700">₹{formatInr(sponsor.amount_covered)}</p>
                  <p className="text-xs text-gray-600">
                    {sponsor.meals_sponsored} {sponsor.meals_sponsored === 1 ? 'meal' : 'meals'} sponsored
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
