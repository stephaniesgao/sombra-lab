# Pilot demonstration: Barrio 20 (about 15 minutes)

Run `npm --prefix sombra-lab/app run dev`, open http://127.0.0.1:5180 and use a wide window. The figures below are from the 2026-12-06 build. They will change when the data is refreshed.

## 1. Explore: what the data is (2 min)

1. Click **Go to pilot**, then **3D**. Real surveyed volumes (Tejido and NHT) surround Barrio 20.
2. Point out the **amber blocks**. These are the 316 housing envelopes for which the NHT release has *no height*. They are drawn at an **assumed 6 m**, and the legend says so.
3. Read the summary panel:
   - 36.2 ha polygon.
   - About 21,800 modelled residents in 2010 (a dasymetric estimate, not a count).
   - 7 listed refuges in the detail area.
   - Every figure carries a *modelled* badge where applicable.

## 2. Heat Lab: sun and shade (4 min)

1. Set the date to a summer day and drag the time to **18:30**. Shadows stretch east-northeast, away from a sun at 253°.
2. The panel warns that Barrio 20 shadows use the **assumed 6 m** height, and the shaded-share figure carries the same label.
3. Switch **Assumed height** to *None — show as unknown*. Barrio 20 becomes hatched, and about 80 % of the polygon is reported as unknown exposure. Then try 3 m and 9 m to show how much the answer depends on the missing data. Switch back to 6 m.
4. Click **Direct-sun hours (day)**, which takes a few seconds. This gives the cumulative clear-sky exposure and the most exposed squares and parks.
5. Optionally, **Compare with date** shows a winter vs. summer difference.
6. Scroll down to show the observed layers: the two SMN stations and the city monthly series. They are *point observations, not a heat map*. The Barrio 20 sensors are listed as *missing* (a data request).

## 3. Accessibility: who can reach a refuge (3 min)

1. Choose the **Older adult** speed. With the default filter (all listed), about 54 % of modelled pilot residents are within 10 minutes.
2. Switch the filter to **Only open per stated hours** and pick Sunday 15:00. 39 refuges drop out, and coverage changes accordingly. This is the cost of unknown hours.
3. **Routes:** click an origin and a destination on streets. The table compares shortest, balanced and most-shaded routes, in minutes in sun, in shade and unknown. Say clearly that none of them is "safe".

## 4. Vulnerability (2 min)

1. Show **Households with NBI (%)**. Point out the *missing* badges for age and housing (Census 2022 request).
2. Switch to **Composite index**. Adjust weights; the **Stability** column shows which priorities survive ±50 % weight changes.

## 5. Partners, Simulator and Campaign (4 min)

1. **Partners → Run.** The top candidate (a supermarket) adds about 5,000 modelled residents within 10 minutes. It is drawn hollow (*hypothetical*), with its explanation and overlap.
2. Click **→ test in simulator**. The **Simulator** shows the same +5,006 against the baseline. Optionally enter a cost with its source, then **Save** or export **JSON**.
3. In the **Outreach tracker**, move the candidate to *contacted*. Only *confirmed* partners turn solid.
4. **Campaign Studio:** choose Older adults and the pilot polygon, then **Generate brief**. The editable Markdown cites a source for each figure, lists what is missing, and frames recommendations as hypotheses.

## 6. Close with the Data Catalogue

Cover the 29 sources with licence, date and kind; the excluded Ciudad 3D (permitted envelopes ≠ buildings); and the **government data requests** that would remove the main gaps: Barrio 20 heights, sensors, Census 2022 by radio, and verified refuge hours.
