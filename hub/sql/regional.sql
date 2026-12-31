-- Each world region collects into its own small database. A region that fails cannot hold up the others.
create table weather (airport text, event_at text, arrived_at text, gust real, visibility real, sky text, risk text);
create table aircraft (call text, event_at text, airline text, type text, lat real, lon real, feet real, airport text);
