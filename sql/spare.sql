-- Empty space on freighters, by US departure airport and destination country, in tonnes a day over the last 12 months.
-- It is space that flew empty, which is not the same as space that was for sale.
create or replace table spare as
select DEST_COUNTRY as lane, ORIGIN as airport,
       sum(greatest(PAYLOAD - FREIGHT - MAIL, 0)) / 2204.62 / 365 as tonnes
from segment
where ORIGIN_COUNTRY = 'US' and DEST_COUNTRY <> 'US' and AIRCRAFT_CONFIG = 2
  and make_date(YEAR, MONTH, 1) > (select max(make_date(YEAR, MONTH, 1)) from segment) - interval 12 month
group by all;
