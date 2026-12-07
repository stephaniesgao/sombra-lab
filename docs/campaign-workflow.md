# Campaign and partnership workflow

This describes how a GCBA or Minerva team uses SOMBRA Lab to go from evidence to an outreach plan. Every recommendation the tool produces is a **hypothesis to test with residents and partners**. None of them is a finding.

## 1. Frame the area and the audience (Campaign Studio)

- Pick an area: the pilot polygon, the detail area, or a barrio.
- Pick an audience: older adults, caregivers of older adults, young children and their caregivers, school-aged children and families, residents of barrios populares, or general pedestrians. Each audience comes with its relevant institutions and a default walking speed.
- The studio pulls the current evidence and attaches its source to each item:
  - Modelled shade share at the chosen time.
  - Modelled residents within 10 minutes of a listed refuge.
  - Refuges with unknown hours.
  - Missing data, for example age by radio.

## 2. Check exposure and access (Heat Lab, Accessibility)

- **Heat Lab.** Run the cumulative sun for a hot-season date. Note the most exposed public spaces and the share of ground that is *unknown*.
- **Accessibility.** Run 5/10/15/20-minute coverage with the slow-walker preset and the "stated open" filter, then repeat with "open or unknown". The difference between the two is the uncertainty caused by unknown hours.

## 3. Find partner hypotheses (Partners)

- Run greedy maximum coverage with the categories that plausibly offer shade, water or seating.
- Each result explains its marginal gain and its overlap.
- Results are drawn **hollow (hypothetical)**.

## 4. Test in the simulator

- Add the top candidates, a hydration point, a shade structure, or extended hours at an existing refuge.
- Compare against the baseline. The comparison reports change in coverage, shaded share and route sun minutes.
- Costs are optional and entered by hand (ARS), each with a "cost source" field next to it. The tool never supplies a cost.
- Save the scenario in the browser, or export it as JSON (interventions, costs with sources, and the baseline-vs-scenario comparison).

## 5. Outreach (Partners → Outreach tracker)

- Status moves through not contacted → contacted → interested → under discussion → **confirmed** (or declined).
- Only *confirmed* partners are drawn filled and can be counted as resources.
- Export the tracker as CSV for the team. It contains business names and locations only, with no personal contact data.

## 6. Write the brief (Campaign Studio)

- Edit the generated markdown brief: objective, audience, area, evidence with sources, hypotheses, partner shortlist, messages, channels, and how success will be measured.
- Success is measured with **process indicators** such as partners confirmed, refuges with verified hours and outreach reach. Health outcomes are not used as indicators.
- Export as Markdown.

## 7. Verify and update data

Field visits should confirm refuge hours, water and access. Record the results in the refuge registry (data request 5). The next pipeline run then picks them up, and `last_verified` is set.
