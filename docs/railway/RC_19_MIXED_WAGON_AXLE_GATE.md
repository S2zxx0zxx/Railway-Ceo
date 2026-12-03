# RC-19 wagon-local loading gate

Versioned new private cargo services can have a mixed box/hopper consist.
The authority uses the actual catalog entries for each wagon's tare and
rated payload. The illustrative game consist has 18 or 20 wagons depending
on the traction model; its declared combined wagon tare cannot exceed the
published game consist tare. Each group has four balanced wagon axles with
a fictional 21 t limit on the steel corridor and 22.5 t elsewhere. These
are game design inputs, not classifications of the real lines.

For each wagon, admission is the lower of rated cargo mass, cargo that fits
at the declared bulk density, and allowable axle load times axle count minus
tare. The engine preserves integer division direction: capacity rounds down
and the maximum loaded axle rounds up. The authority combines the resulting
limits with the template's total mass and volume, then verifies actual
booked tonnes against the same declared wagon groups before deriving motion
and energy. The trip receipt shows scheduled wagon groups, booked kg, and
peak computed load. Cargo remains one commodity for the entire through
journey; multiple commodity consignments with intermediate transfers,
powered vehicle axle validation and surveyed route limits remain open.
Existing saves preserve their previously authorized loading model.

Grid export is separately included in actual trip contribution (not in
quoted ticket/cargo sales) so the new feeder posting and evaluated margin
reconcile. One cash credit stays recorded per validated metered export.
