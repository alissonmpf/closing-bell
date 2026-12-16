-- Every statement can run again on a database that already has the tables.

-- One row per stock per trading day, as B3 printed it: prices are not adjusted for corporate events.
create table if not exists quotes (
  date date not null,
  ticker text not null,
  name text not null,
  open numeric not null,
  high numeric not null,
  low numeric not null,
  close numeric not null,
  trades integer not null,
  volume numeric not null, -- BRL
  primary key (date, ticker),
  check (0 < low and low <= least(open, close) and greatest(open, close) <= high)
);

-- B3 classifies companies by the four-letter root of the ticker (PETR for PETR3 and PETR4). A root
-- that leaves B3's list keeps its last sector, so a delisted stock still groups with its peers.
create table if not exists sectors (
  root text primary key,
  sector text not null,
  subsector text not null,
  segment text not null
);

create table if not exists ibovespa (
  date date primary key,
  close numeric not null
);
