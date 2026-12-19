# Mortgage Buddy

Play with mortgage payment strategies before (or after) you sign.

The first tool answers a common question: **should spare cash go to extra mortgage principal, or into an index fund like the S&P 500?** Enter your loan, how much extra you can put aside each month (and any lump sum today), what you expect the market to return and your taxes. Mortgage Buddy shows:

- **The breakpoint**: the yearly market return at which investing and prepaying finish even. Above it investing wins; below it prepaying wins. With no taxes it equals your mortgage rate; tax on gains raises it, deducting mortgage interest lowers it.
- **Who is ahead, year by year**: how far investing (or your own mix) is ahead of putting everything on the mortgage, and when the prepay plan clears the loan.
- **Markets are bumpy**: 1,000 simulated market histories with the same average return, showing how often investing actually wins and how badly it can lose.
- **Finding your mix**: the typical and bad-market outcome for every split between prepaying and investing, so you can trade expected gain for safety.
- A year-by-year table of balances and net worth.

### How plans are compared

Every plan spends exactly the same cash each month: the regular payment plus your spare cash. The plans differ only in where the spare cash goes. When a plan pays the loan off early, the whole monthly amount goes to the market from then on, which keeps the comparison fair. Net worth = investments after capital gains tax − remaining loan balance, measured at the comparison year you choose.

Not modelled: fees, dividend taxes along the way, inflation, PMI, escrow, refinancing and the value of an emergency fund. It's an educational tool, not financial advice.

## Run it

It's a static page with no build step and no dependencies.

```bash
npm start            # or: python3 -m http.server 8000
```

Then open http://localhost:8000.

## Test

The calculation engine (`src/engine.js`) is plain JavaScript with no DOM, tested with Node's built-in runner (Node 18+):

```bash
npm test
```

## Layout

| Path | What it is |
|---|---|
| `index.html`, `styles.css` | The page |
| `src/engine.js` | Amortization, strategy simulation, breakeven search, Monte Carlo |
| `src/charts.js` | Small SVG line chart and histogram with tooltips |
| `src/app.js` | Reads inputs, runs the engine, draws everything; remembers inputs in localStorage |
| `test/engine.test.js` | Engine tests |
