import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import type { DayData } from './api.ts';
import { LEGEND, money, percent, price, step } from './format.ts';
import { sectorName, t } from './i18n.ts';
import { squarify } from './treemap.ts';

type Stock = DayData['stocks'][number];

const HEADER = 20; // sector name strip, in px
const GAP = 2; // surface gap between sectors, in px

/** Sectors as blocks and stocks as tiles, sized by traded volume and colored by the day's change. */
export function MarketMap({ data }: { data: DayData }) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [tip, setTip] = useState<{ stock: Stock; x: number; y: number } | null>(null);

  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => setSize({ w: entry.contentRect.width, h: entry.contentRect.height }));
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, []);

  const stocks = Map.groupBy(data.stocks, (s) => s.sector);
  const sectors = data.sectors.filter((s) => s.volume > 0);
  const blocks = squarify(sectors.map((s) => s.volume), { x: 0, y: 0, w: size.w, h: size.h });

  const hover = (event: PointerEvent) => {
    const tile = (event.target as HTMLElement).closest<HTMLElement>('[data-ticker]');
    const stock = tile && data.stocks.find((s) => s.ticker === tile.dataset.ticker);
    const area = box.current!.getBoundingClientRect();
    setTip(stock ? { stock, x: event.clientX - area.left, y: event.clientY - area.top } : null);
  };

  return (
    <div className="map" ref={box} onPointerMove={hover} onPointerDown={hover}
      onPointerLeave={(e) => e.pointerType === 'mouse' && setTip(null)} role="img"
      aria-label={t('Market map: {n} stocks in {s} sectors. The table view lists every value.', { n: data.stocks.length, s: sectors.length })}>
      {sectors.map((sector, i) => {
        const b = blocks[i];
        const w = b.w - GAP;
        const h = b.h - GAP;
        if (w <= 0 || h <= 0) return null;
        const header = w > 64 && h > 44 ? HEADER : 0;
        const list = stocks.get(sector.sector) ?? [];
        const tiles = squarify(list.map((s) => s.volume), { x: 0, y: header, w, h: h - header });
        return (
          <div key={sector.sector ?? ''} className="map-sector" style={{ left: b.x + GAP / 2, top: b.y + GAP / 2, width: w, height: h }}>
            {header > 0 && (
              <div className="map-sector-name">
                <span>{sectorName(sector.sector)}</span>
                <span>{percent(sector.change)}</span>
              </div>
            )}
            {list.map((stock, j) => {
              const r = tiles[j];
              const label = r.w > 38 && r.h > 18;
              return (
                <div key={stock.ticker} data-ticker={stock.ticker} className="map-tile" data-step={step(stock.change)}
                  style={{ left: r.x, top: r.y, width: r.w, height: r.h }}>
                  {label && <b>{stock.ticker}</b>}
                  {label && r.h > 34 && r.w > 52 && <span>{percent(stock.change)}</span>}
                </div>
              );
            })}
          </div>
        );
      })}
      {tip && (
        <div className="map-tip" style={{ left: Math.min(tip.x + 14, size.w - 230), top: tip.y + 18 > size.h - 120 ? tip.y - 126 : tip.y + 18 }}>
          <b>{tip.stock.ticker}</b> <span className="muted">{tip.stock.name}</span>
          <div className="muted">{sectorName(tip.stock.sector)}</div>
          <dl>
            <dt>{t('Close')}</dt><dd>{price(tip.stock.close)}</dd>
            <dt>{t('Change')}</dt><dd>{percent(tip.stock.change)}</dd>
            <dt>{t('Traded')}</dt><dd>{money(tip.stock.volume)}</dd>
          </dl>
        </div>
      )}
    </div>
  );
}

/** The diverging scale: three steps of crimson, a neutral band, three steps of petrol blue. */
export function MapLegend() {
  return (
    <div className="legend" aria-hidden="true">
      <div className="legend-scale">
        {[-3, -2, -1, 0, 1, 2, 3].map((s) => <span key={s} data-step={s} />)}
      </div>
      <div className="legend-ticks">
        {LEGEND.map((v, i) => (
          <span key={v} style={{ left: `${((i + 1) / 7) * 100}%` }}>{percent(v).replace(/[,.]00/, '').replace(/([,.]5)0/, '$1')}</span>
        ))}
      </div>
    </div>
  );
}
