-- D-085: guests only send requests; staff accept or decline. Existing instant-book pages become request pages.
UPDATE "Listing" SET "bookingMode" = 'request' WHERE "bookingMode" <> 'request';
