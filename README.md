# Cotton Chain Trace

An interactive page that traces a cotton or yarn defect back to its source, with and without digital product passports. It runs one incident at a time on the networks used in the paper: 17 U.S. cotton states, 30 spinning mill areas and 40 fabric plants in the United States and Central America.

![The tool at the decision point of one incident](docs/screenshot.png)

## Run it

Open `index.html` in a browser. There is nothing to install, and the page loads nothing from other sites.

To publish it with GitHub Pages, open **Settings > Pages**, choose **Deploy from a branch**, and select `main` and `/ (root)`.

## Use it

1. Choose the defect, the passport record (one step back or full chain) and the coverage.
2. Select **Release bad lot**. Rolls travel to the fabric plants, and some are flagged as claims.
3. The run pauses at the decision point, by default after three claims. Compare the good cotton on hold and the audits until the source is found.
4. Select **Continue** to see how later claims change the answer, or click a state or mill area to make it the source.

A link can repeat one incident. For example, `index.html?network=1&seed=7&depth=full` gives the screenshot above. `view=map` opens the map.

## Model

`model.js` implements the network, the lot-aware composite likelihood (LACL), the 95% suspect set, the hold and the audit order from the paper. The tool assumes that mills keep bales apart; laydown mixing is studied only in the paper.

Run `node tests/check_model.js` to compare it with the paper's Python simulator. The test scores 960 stored incidents (belief, hold, suspect set and audits) and draws 10,000 new ones:

| After three claims, cotton | Hold (thousand bales), tool | Hold, paper | Audits, tool | Audits, paper |
|---|---|---|---|---|
| No passport | 17.3 | 17.6 | 1.92 | 1.96 |
| One step back, all rolls | 9.9 | 9.8 | 1.29 | 1.31 |
| Full chain, 30% of rolls | 6.8 | 6.8 | 1.33 | 1.31 |

The two columns differ slightly because the incidents are different random draws. A single incident can go either way, so use the paper for averages.

## Files

| File | Content |
|---|---|
| `index.html`, `style.css`, `app.js` | Page and interface |
| `model.js` | Model, also runs in Node |
| `data/networks.js` | The 40 simulated networks |
| `data/basemap.js` | Coastlines and state borders |
| `scripts/export_data.py` | Writes the two data files and the test cases from the paper's simulator |
| `tests/` | Comparison with the simulator |

`export_data.py` needs the simulator's `code` folder, which is not part of this repository.

## Data

Nodes are areas, not firms. Links are simulated around public data: USDA NASS (2024 cotton production), USDA ERS (mill use), BLS QCEW (establishments), UN Comtrade and U.S. Census Bureau (2024 cotton yarn exports). The National Cotton Council gives 1,217 T-shirts per bale. The base map is from Natural Earth (public domain).

The tracing model extends Horn, A. L., and Friedrich, H. (2019), [Locating the source of large-scale outbreaks of foodborne disease](https://doi.org/10.1098/rsif.2018.0624), *Journal of the Royal Society Interface* 16, 20180624.

## License

Code: MIT, see `LICENSE`. If you use the tool, please cite the paper.
