import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import Disclaimer from '../components/Disclaimer.jsx';
import SuggestedContributionCard from '../components/SuggestedContributionCard.jsx';
import { getListing, parseServerDate } from '../api/client.js';
import { useRoleContext } from '../context/RoleContext.jsx';

export default function ListingDetail() {
  const { id } = useParams();
  const { currentRole } = useRoleContext();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    setData(null);
    setError(null);
    getListing(id, currentRole)
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((err) => {
        if (!cancelled) setError(err.message);
      });
    return () => {
      cancelled = true;
    };
  }, [id, currentRole]);

  if (error) {
    return (
      <div role="alert" className="rounded-xl border-2 border-red-600 bg-red-50 p-3 text-red-700">
        {error}
      </div>
    );
  }
  if (!data) return <p className="text-gray-600">Loading listing…</p>;

  const { listing, handling, allergens, pickup_record: pickupRecord } = data;
  const doNotConsumeAfter = handling?.do_not_consume_after;
  const doNotConsumeText = doNotConsumeAfter ? new Date(doNotConsumeAfter).toLocaleString() : '—';
  const expired = listing.status === 'expired' || handling?.time_window_minutes === 0;
  const photoSrc =
    typeof listing.photo_data_url === 'string' &&
    /^data:image\/(jpeg|png|webp);base64,/.test(listing.photo_data_url)
      ? listing.photo_data_url
      : null;
  const formatTimestamp = (value) => {
    const parsed = parseServerDate(value);
    return parsed ? parsed.toLocaleString() : '—';
  };
  const lifecycleRows = pickupRecord
    ? [
        { label: 'Posted', value: pickupRecord.posted_at },
        { label: 'Claimed', value: pickupRecord.claimed_at },
        { label: 'Collected', value: pickupRecord.collected_at },
        { label: 'Delivered', value: pickupRecord.delivered_at },
      ].filter((row) => Boolean(row.value))
    : [];

  return (
    <article className="space-y-4">
      {expired && (
        <p role="alert" className="rounded-xl border-2 border-red-600 bg-red-50 p-3 text-lg font-bold text-red-700">EXPIRED</p>
      )}
      {photoSrc && (
        <div className="overflow-hidden rounded-2xl border border-gray-200 bg-gray-50">
          <img
            src={photoSrc}
            alt={`${listing.food_type.replace(/_/g, ' ')} surplus food listing`}
            className="max-h-80 w-full object-cover"
          />
        </div>
      )}
      <h1 className="text-2xl font-bold capitalize">{listing.food_type.replace(/_/g, ' ')}</h1>
      <p className="text-base">
        {listing.quantity_value} {listing.quantity_unit} · Status: <span className="capitalize">{listing.status}</span>
      </p>
      <p className="text-base">Pick up by {listing.pickup_by ? new Date(listing.pickup_by).toLocaleString() : '—'}</p>

      <section className="rounded-2xl border border-gray-200 p-4">
        <h2 className="font-semibold">Storage handling</h2>
        <p className="text-base">{handling?.storage_instruction || '—'}</p>
      </section>

      <section className="rounded-2xl border border-gray-200 p-4">
        <h2 className="font-semibold">Allergens</h2>
        <p className="text-base">{allergens && allergens.length > 0 ? allergens.join(', ') : 'None declared'}</p>
      </section>

      {typeof data.pickup_instructions === 'string' && data.pickup_instructions.trim() !== '' && (
        <section className="rounded-2xl border border-gray-200 p-4">
          <h2 className="font-semibold">Pickup instructions</h2>
          <p className="text-base">{data.pickup_instructions}</p>
        </section>
      )}

      {pickupRecord && (
        <section className="rounded-2xl border border-gray-200 p-4 space-y-2" aria-labelledby="pickup-record-heading">
          <h2 id="pickup-record-heading" className="font-semibold">Pickup record</h2>
          <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-gray-600">Status</dt>
              <dd className="font-medium capitalize">{pickupRecord.status || '—'}</dd>
            </div>
            <div>
              <dt className="text-gray-600">Pickup area</dt>
              <dd className="font-medium">{pickupRecord.area || '—'}</dd>
            </div>
            <div>
              <dt className="text-gray-600">Pickup window ends</dt>
              <dd className="font-medium">{formatTimestamp(pickupRecord.pickup_by)}</dd>
            </div>
            {(pickupRecord.volunteer_name || pickupRecord.volunteer_id) && (
              <div>
                <dt className="text-gray-600">Assigned volunteer</dt>
                <dd className="font-medium">
                  {pickupRecord.volunteer_name || pickupRecord.volunteer_id}
                  {pickupRecord.volunteer_name && pickupRecord.volunteer_id ? ` (${pickupRecord.volunteer_id})` : ''}
                </dd>
              </div>
            )}
            {(pickupRecord.receiver_name || pickupRecord.receiver_id) && (
              <div>
                <dt className="text-gray-600">Receiver</dt>
                <dd className="font-medium">
                  {pickupRecord.receiver_name || pickupRecord.receiver_id}
                  {pickupRecord.receiver_name && pickupRecord.receiver_id ? ` (${pickupRecord.receiver_id})` : ''}
                </dd>
              </div>
            )}
          </dl>
          {lifecycleRows.length > 0 && (
            <dl className="grid grid-cols-1 gap-2 border-t border-gray-100 pt-2 text-sm sm:grid-cols-2">
              {lifecycleRows.map((row) => (
                <div key={row.label}>
                  <dt className="text-gray-600">{row.label}</dt>
                  <dd className="font-medium">{formatTimestamp(row.value)}</dd>
                </div>
              ))}
            </dl>
          )}
        </section>
      )}

      <p className="text-lg font-bold text-red-700">Do not consume after {doNotConsumeText}</p>

      <SuggestedContributionCard suggestion={data.suggested_contribution} />

      <Disclaimer />
    </article>
  );
}
