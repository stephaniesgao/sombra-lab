# Tree canopy model

Source: GCBA *Arbolado público lineal 2017–2018*, the street-tree census. It gives point location, species, total height (`altura_arbol`) and trunk diameter at breast height (`diametro_altura_pecho`, cm). Trees inside parks are **not** in this dataset (see "Gaps" below).

## Crown geometry (an estimate)

The census does not record crown diameter, so crown size has to be estimated:

```
r  = clamp(0.5 + 0.06 · DBH_cm, 0.75 m, 0.5 · H)        crown radius
hc = max(H − r, 0.6 · H)                                 crown-centre height
```

- **Rationale.** For urban broadleaf street trees, crown diameter grows roughly linearly with DBH. Across species, published allometries mostly fall between 0.08 and 0.15 m of diameter per cm of DBH, which is 0.04–0.075 m of radius. The value 0.06 sits in that range. The clamps stop small or young trees from getting zero crowns and stop tall narrow trees from getting implausibly wide ones.
- **Limits.** This is **not calibrated for Buenos Aires species**. Tipas (*Tipuana tipu*), plátanos and fresnos differ a lot in form, and pollarding is common. Every crown in the data has `crown_source: "estimated from DBH"`.
- **Calibration path.** Use an inventory with measured crown diameters, or LiDAR / a DSM from the city's photogrammetry, through a data request. Fit r = f(DBH, species) for the 10 most common species.

## Transmissivity τ

τ is the fraction of direct beam passing through a crown. It is a **global assumption** with a default of 0.25. Reported leaf-on values for urban broadleaves are roughly 0.05–0.4. The Heat Lab slider covers 0–0.6.

The model does not vary τ by season. In winter, deciduous species (plátano, fresno) let through far more light, so winter results understate sun under those trees. Species-specific and seasonal τ is listed as future work.

## Gaps

- Trees in squares, parks and private land are missing, so canopy cover inside green spaces is under-represented.
- Trees inside Barrio 20 are largely missing as well. The street-tree census covers formal streets only.
- The inventory dates from 2017–18. Removals and plantings since then are not reflected.
- Simulated trees in the intervention simulator use the same allometry with user-entered H and DBH. They are labelled hypothetical.
