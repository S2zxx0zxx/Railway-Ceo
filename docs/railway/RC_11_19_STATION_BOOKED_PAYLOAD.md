# Station-booked payload in private play
Two new opt-in itinerary patterns cover delivery at an intermediate station and a later pickup. The Howrah–Kharagpur Local unloads its paid passengers at Kharagpur and continues to Tatanagar empty. The Kharagpur Parcel Pickup starts empty at Howrah, loads in Kharagpur and takes the booked parcels to Tatanagar. Both are fictional services on the private scenario network, not real railroad operating data.

New companies pin station-booked-payload-v1 in their recipe. Previously saved companies keep the prior recipe and authenticated state. No new global default affects unmarked movement plans.

The receipt locks actual OD allocations by segment. Dispatch projects and reserves energy using each segment’s payload and verifies the same witness from the immutable booking on reopen. The consist comes to a timed station stop before changing its load. Occupation and settlement use the same reconstructed plan. Booking beyond the train's capacity is still rejected, and passenger mass, freight weight and wagon capacity are independently validated. The original scalar receipt remains valid for full-route templates.

Integrated regressions use paid bookings, energy reservation, changed wheel-work only on the loaded legs, settlement and exact reopened snapshots. This is not a new cross-commodity inventory protocol; simultaneous different density classes per wagon, producer guarantees for unrelated parcels, and real-network calibration are not claimed.
