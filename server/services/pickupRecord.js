/**
 * Builds the standardized `pickup_record` object from a listing row.
 *
 * Confirmed field provenance (`server/db/schema.sql` `listings` table and
 * `PROMPT-LOG.md` Screen 5 / GET /api/listings/:id contract):
 * - status: listings.status ('posted' | 'claimed' | 'collected' | 'delivered' | 'expired')
 * - area: listings.area (pickup zone inherited from donor.area on creation)
 * - pickup_by: listings.pickup_by (required pickup deadline set at POST /api/listings)
 * - posted_at: listings.posted_at (listing creation timestamp, UTC SQLite datetime)
 * - claimed_at: listings.claimed_at (set by POST /api/listings/:id/claim, or null)
 * - collected_at: listings.collected_at (set by POST /api/listings/:id/transition to='collected', or null)
 * - delivered_at: listings.delivered_at (set by POST /api/listings/:id/transition to='delivered', or null)
 * - volunteer_id: listings.claimed_by_volunteer_id (assigned volunteer ID, or null)
 * - volunteer_name: joined volunteers.name (claimed_by_volunteer_name / volunteer_name, or null)
 * - receiver_id: listings.claimed_by_receiver_id (claiming receiver ID, or null)
 * - receiver_name: joined receivers.name (claimed_by_receiver_name / receiver_name, or null)
 *
 * Note: Role-scoped `pickup_instructions` remains a separate top-level field in
 * `GET /api/listings/:id` (visible only to `role=volunteer`).
 */
function buildPickupRecord(listing) {
  if (!listing || typeof listing !== 'object') {
    throw new TypeError('listing object is required to build a pickup record');
  }

  return {
    status: listing.status ?? null,
    area: listing.area ?? null,
    pickup_by: listing.pickup_by ?? null,
    posted_at: listing.posted_at ?? null,
    claimed_at: listing.claimed_at ?? null,
    collected_at: listing.collected_at ?? null,
    delivered_at: listing.delivered_at ?? null,
    volunteer_id: listing.claimed_by_volunteer_id ?? listing.volunteer_id ?? null,
    volunteer_name: listing.claimed_by_volunteer_name ?? listing.volunteer_name ?? null,
    receiver_id: listing.claimed_by_receiver_id ?? listing.receiver_id ?? null,
    receiver_name: listing.claimed_by_receiver_name ?? listing.receiver_name ?? null,
  };
}

module.exports = { buildPickupRecord };
