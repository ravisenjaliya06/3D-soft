# Phinx — Test Report (11-12-2026)

Code: commit `da0889e7` + niche na 5 fix (fix hju commit nathi thaya).

## 1. Auto checks

| Check | Result |
|---|---|
| TypeScript typecheck | Pass |
| ESLint (3dmodel, material) | Pass |
| ESLint (mes, services) — fix pehla | Pass |
| Django system check | Pass |
| Baki migrations | Nathi |
| API test (price import + production), alag test database par | 19/19 pass |

## 2. Malya ane fix karya

| # | Problem | Fix | Verify | File |
|---|---|---|---|---|
| 1 | 2D mode ma "Render View" click karo to kai nathi thatu | Message aave che: "Switch to 3D..." | Browser ma joyu | `3dmodel/header/header.tsx` |
| 2 | Render View ma camera floor ni niche jati rehti | Camera floor thi upar j rahe che | Browser ma joyu | `3dmodel/render/createViewer.ts` |
| 3 | Price file ma `inf` jevi value hoy to server crash (500) | Evi value ignore thay che | API test | `backend/material/views.py` |
| 4 | Dispatch/delivery ma khoti date (month 13) thi server crash (500) | Khoti date khali ganay che | API test | `backend/mes_portal/views.py` |
| 5 | Button par "Apply 1 price changes" | "Apply 1 price change" | Typecheck, lint | `material/components/PriceImport.tsx` |

## 3. Browser ma test karyu

| Feature | Result |
|---|---|
| Login page | Khule che |
| Render View: open, day, night, ceiling light | Chale che |
| False ceiling + cove light | Chale che (night ma cove no glow dekhayo) |
| Materials page | Khule che |
| Import prices: CSV preview (save nathi karyu) | 1 update, 1 not found, barabar |
| Production (MES) page, Production column, Track button | Dekhay che |

Console ma, jya check karyu tya, koi error nahoti.

## 4. Test NATHI karyu (tamare jovu)

| Su | Kem nathi karyu |
|---|---|
| BOQ Excel/PDF, panel labels, packing list PDF | File download thay |
| Track screen (scan, dispatch) UI | Kholva thi tamara database ma record bane; API test thi check karyu che |
| `.xlsx` file import, "Apply" button | Tamara real prices badlay |
| 4K/HD photo save, drawer/door open | Baki |
| Estimate panel, nesting, share link, catalog, login/register | Aa round ma nathi |

## 5. Dhyan rakhva jevu (fix nathi karyu)

1. **2D ma dorela walls save karya vagar page chhodo to jata rahe che.** Test vakhte `/material` page par javathi screen par na "UNSAVED" walls (login pachhi dorela) reload ma pachha na aavya, ane local draft pan nahoto. Code jota lage che ke leave-warning fakt 3D mode ma che ane wall drawing draft ma nathi jatu. Aa pakku karvu baki che.
2. Production page ma "Deleted" status wala designs pan dekhay che, Track button sathe.
3. Design save ma koi pan database error aave to message "Could not generate unique project code" aave che, je khoto marg batave (`backend/design/models.py`).
4. Track screen kholva matra thi te design no khali production record bani jay che.
