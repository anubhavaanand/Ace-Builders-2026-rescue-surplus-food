export default function SuggestedContributionCard({ suggestion }) {
  if (!suggestion) return null;

  const amount = Number.isFinite(suggestion.amount_inr) ? suggestion.amount_inr : 0;
  const base = Number.isFinite(suggestion.base_inr) ? suggestion.base_inr : 0;
  const perKm = Number.isFinite(suggestion.per_km_inr) ? suggestion.per_km_inr : 0;
  const distanceKm = Number.isFinite(suggestion.distance_km) ? suggestion.distance_km : 0;
  const receiverCharge = Number.isFinite(suggestion.receiver_charge_inr)
    ? suggestion.receiver_charge_inr
    : 0;

  return (
    <section
      aria-label="Suggested contribution"
      className="rounded-2xl border border-gray-200 bg-white p-4 space-y-2"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold text-gray-900">Suggested contribution</h2>
        <span className="rounded-full bg-green-50 px-2.5 py-0.5 text-xs font-semibold text-green-700">
          Optional
        </span>
      </div>

      <p className="text-2xl font-bold text-green-700">₹{amount}</p>

      <p className="font-mono text-sm text-gray-700">{suggestion.formula || '₹0'}</p>

      {amount > 0 && (
        <dl className="grid grid-cols-3 gap-2 rounded-lg bg-gray-50 p-3 text-sm">
          <div>
            <dt className="text-gray-500">Base</dt>
            <dd className="font-semibold text-gray-900">₹{base}</dd>
          </div>
          <div>
            <dt className="text-gray-500">Per km</dt>
            <dd className="font-semibold text-gray-900">₹{perKm}</dd>
          </div>
          <div>
            <dt className="text-gray-500">Distance</dt>
            <dd className="font-semibold text-gray-900">{distanceKm} km</dd>
          </div>
        </dl>
      )}

      <p className="text-sm text-gray-600">
        Optional suggestion only — never a gate; receivers always pay ₹{receiverCharge}.
      </p>
    </section>
  );
}
