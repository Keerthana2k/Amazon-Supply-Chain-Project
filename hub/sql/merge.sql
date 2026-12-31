-- Join one region's database, attached as "local", into the central one. Running it twice changes nothing.
-- If a report comes in again with a later arrival time, it is a correction: it replaces the old one and is counted.
insert into weather (airport, event_at, arrived_at, loaded_at, region, gust, visibility, sky, risk)
select airport, event_at, max(arrived_at), :now, :region, gust, visibility, sky, risk
from local.weather
where true
group by airport, event_at
on conflict (airport, event_at) do update set
    arrived_at = excluded.arrived_at, loaded_at = excluded.loaded_at, gust = excluded.gust, visibility = excluded.visibility,
    sky = excluded.sky, risk = excluded.risk, versions = versions + 1
where excluded.arrived_at > weather.arrived_at;

insert or ignore into aircraft (call, event_at, loaded_at, region, airline, type, lat, lon, feet, airport)
select call, event_at, :now, :region, airline, type, lat, lon, feet, airport from local.aircraft;
