import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import StatusBadge from '../components/StatusBadge.jsx';
import { getDonorHistory, getDonors, parseServerDate } from '../api/client.js';
import { useRoleContext } from '../context/RoleContext.jsx';

function StatCard({ label, value, unit }) {
  return (
    <div className="rounded-2xl border border-gray-200 p-4">
      <p className="text-sm font-medium text-gray-600">{label}</p>
      <p className="mt-1 text-2xl font-bold text-gray-900">
        {value ?? '—'}
        {unit && value != null ? <span className="ml-1 text-sm font-semibold text-gray-600">{unit}</span> : null}
      </p>
    </div>
  );
}

export default function DonorHistory() {
  const { donorId: defaultDonorId } = useRoleContext();
  const [donors, setDonors] = useState([]);
  const [selectedDonorId, setSelectedDonorId] = useState(defaultDonorId || '');
  const [history, setHistory] = useState(null);
  const [loadingDonors, setLoadingDonors] = useState(true);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    setLoadingDonors(true);
    getDonors()
      .then((list) => {
        if (cancelled) return;
        const rows = Array.isArray(list) ? list : [];
        setDonors(rows);
        if (rows.length > 0) {
          setSelectedDonorId((prev) =>
            rows.some((d) => d.id === prev) ? prev : rows[0].id
          );
        } else {
          setSelectedDonorId('');
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err.message);
      })
      .finally(() => {
        if (!cancelled) setLoadingDonors(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const loadHistory = useCallback(async (id) => {
    if (!id) {
      setHistory(null);
      return;
    }
    setLoadingHistory(true);
    setError(null);
    try {
      const data = await getDonorHistory(id);
      setHistory(data);
    } catch (err) {
      setHistory(null);
      setError(err.message);
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  useEffect(() => {
    if (!loadingDonors && selectedDonorId) {
      loadHistory(selectedDonorId);
    }
  }, [loadingDonors, selectedDonorId, loadHistory]);

  const summary = history?.summary || {};
  const listings = history?.listings || [];

  return (
    <section className="space-y-5 p-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Donor history</h1>
        <button
          type="button"
          onClick={() => loadHistory(selectedDonorId)}
          disabled={loadingHistory || !selectedDonorId}
          className="min-h-[48px] rounded-lg border-2 border-green-600 px-4 font-semibold text-green-700 disabled:opacity-60"
        >
          Refresh
        </button>
      </div>

      <div className="space-y-2">
        <label htmlFor="donor-select" className="block text-base font-semibold text-gray-800">
          Donor
        </label>
        <select
          id="donor-select"
          value={selectedDonorId}
          onChange={(e) => setSelectedDonorId(e.target.value)}
          disabled={loadingDonors || donors.length === 0}
          className="min-h-[48px] w-full rounded-lg border-2 border-gray-300 bg-white px-3 text-base disabled:opacity-60"
        >
          {donors.length === 0 ? (
            <option value="">{loadingDonors ? 'Loading donors…' : 'No donors found'}</option>
          ) : (
            donors.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name} ({d.area})
              </option>
            ))
          )}
        </select>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border-2 border-red-600 bg-red-50 p-3 text-red-700">
          {error}
        </div>
      )}

      {(loadingDonors || loadingHistory) && <p className="text-gray-600">Loading history…</p>}

      {!loadingHistory && history && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <StatCard label="Total Posted" value={summary.total_posted} />
            <StatCard label="Delivered" value={summary.total_delivered} />
            <StatCard label="Expired" value={summary.total_expired} />
            <StatCard label="Meals Rescued" value={summary.meals_rescued} unit="meals" />
            <StatCard label="kg Diverted" value={summary.kg_diverted} unit="kg" />
            <StatCard label="CO₂e Avoided" value={summary.co2e_avoided_kg} unit="kg" />
          </div>

          <div className="space-y-3">
            <h2 className="flex items-center gap-2 text-xl font-bold">
              Past listings
              <span className="rounded-full bg-gray-200 px-2 text-base">{listings.length}</span>
            </h2>

            {listings.length === 0 ? (
              <p className="rounded-2xl border border-gray-200 p-4 text-gray-600">
                No listings posted by this donor yet.
              </p>
            ) : (
              <div className="space-y-3">
                {listings.map((listing) => {
                  const postedDate = parseServerDate(listing.posted_at);
                  const deliveredDate = parseServerDate(listing.delivered_at);
                  return (
                    <Link
                      key={listing.id}
                      to={`/listing/${encodeURIComponent(listing.id)}`}
                      className="block space-y-2 rounded-2xl border border-gray-200 p-4 transition-colors hover:border-green-600 focus:outline-none focus:ring-2 focus:ring-green-600"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <StatusBadge status={listing.status} />
                        <span className="text-sm text-gray-600">#{listing.id.slice(0, 8)}</span>
                      </div>
                      <p className="text-base font-semibold capitalize text-gray-900">
                        {String(listing.food_type || '').replace(/_/g, ' ')} · {listing.quantity_value}{' '}
                        {listing.quantity_unit}
                      </p>
                      <p className="text-sm text-gray-700">
                        Posted: {postedDate ? postedDate.toLocaleString() : '—'}
                      </p>
                      {deliveredDate && (
                        <p className="text-sm text-gray-700">
                          Delivered: {deliveredDate.toLocaleString()}
                        </p>
                      )}
                      {(listing.receiver_name || listing.volunteer_name) && (
                        <p className="text-sm text-gray-600">
                          {listing.receiver_name ? `Receiver: ${listing.receiver_name}` : ''}
                          {listing.receiver_name && listing.volunteer_name ? ' · ' : ''}
                          {listing.volunteer_name ? `Volunteer: ${listing.volunteer_name}` : ''}
                        </p>
                      )}
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}
