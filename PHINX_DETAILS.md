# Phinx: agal na kaam ni detail (7 tarikh ni charcha mate)

Saathe vanchvu: `PHINX_ROADMAP.md`. Grahak: kitchen showroom **ane** furniture factory.
Din andaj che, pakka nathi.

## 0. Atyar sudhi thayelu (5 Dec)
- Branch `functioanlites-changes`, commit `03b45ee4` sudhi. **Push nathi karyu.**
- Render View (light, padchhaya, material, darvaja khol-bandh), client share link, notification sudharo, Phinx naam.
- Commit ma nathi: aa be .md file ane `backend/umaboy/media/share_files/` (client files, commit na karvi).

## 1. Door ane window (4–6 din)
**Shu banshe:** wall par door/window mukvu, khasedvu, pahola/unchai/jamin thi unchai badalvi, kadhvu. 2D, 3D, Render View ane share link ma dekhay.
**Rit:** wall na data ma `openings` list (type, wall par antar, width, height, sill). Wall ni geometry ma e jagya e kaanu.
**Adak levu padshe:**
- `sceneCreator/meshBuilder.tsx` (wall geometry), `2dmodel/` (2D ma mukvu)
- `components/3dmodel/store.ts` → undo mate change tapasti list ma `openings` umervu
- Save / load: backend ma navu field (migration lagbhag joishe; pehla tapasvu)
- `render/`: wall chhupay tyare door/window pan sathe chhupay
**Dhyan:** wall khasede ke nani kare to opening bahar na jay; corner thi ochhu antar; juni design em ne em khulvi joie.
**Nakki karva:** door na kaya prakar (single, double, sliding)? window na standard maap?

## 2. Ready kitchen / wardrobe library (5–10 din)
Base unit, wall unit, tall unit, drawer unit, sink unit, corner unit, wardrobe, TV unit.
Hal nu "Save to library" ane catalog j vaparvu; mukhya kaam maap ane material sathe cabinet banavva.
**Tamari pase thi:** standard maap, material, handle/hinge ni list (Excel chale).

## 3. Photo render + light (6–9 din)
- Render View ma "Download photo" (HD / 4K), path tracing thi. Pehla ek trial: library apda three.js sathe chale che ke nahi, ane ek photo ma ketlo time.
- Day / Night, ceiling light on/off, bari mathi suraj (kaam 1 pachi j).
- Design ma saman ke decoration nahi umeray.

## 4. Quotation + BOQ (3–5 din)
Hal che: estimate, cut list CSV, quotation PDF.
Umervu: company logo ane address, client nu naam, margin %, discount, GST, terms, quotation number, BOQ Excel.
**Nakki karva:** bhav sheet par, sq.ft par ke cabinet par? tamaru hal nu quotation format moklo.

## 5. Floor plan / elevation drawing PDF (6–10 din)
Upar thi plan, har wall no elevation, auto maap, title block (company, client, scale, tarikh).
**Nakki karva:** A4 ke A3? ek namuno drawing moklo.

## 6. Panel label + machine file (5–11 din)
Hal che: nesting, XML, SVG, PDF, work order, QR.
Umervu: label PDF (naam, maap, material, edge banding, QR); machine format.
**Tamari pase thi:** CNC company ane model, machine software, ek chalti sample file. Machine par test vagar pakku na kahi shakay.

## 7. Subscription / billing (6–10 din)
Plan, user limit, trial, payment (Razorpay jevu), expiry par shu band thay.
**Nakki karva:** mahine/varshe ketlo bhav, ketla user, free trial ketla divas. Payment account tamare j banavvu padshe.

## Live karta pehla (kaam sathe sathe)
- Live server: migrate (`design` 0036), upload limit, `SECRET_KEY` ane `HOST` env.
- `backend/umaboy/media/share_files/` `.gitignore` ma.
- Ek test fail thato dekhayo: `test_get_design_catalogs_design_with_no_versions` (404 != 200).
- Domain navu nathi; `design.braventotechnology.com` em j che.
- Logo ma "AI MARKETING PLATFORM" tagline; tagline vagar no logo joie.
- Glass, mirror, metal, gloss material Render View ma haju check nathi thaya.
- Panel plank length lock: tamari samjuti baaki.

## 7 tarikhe lai aavjo
1. CNC machine company / model + sample file
2. Hal nu quotation format + drawing no namuno
3. Cabinet na standard maap ane material list
4. Door / window na prakar ane maap
5. Subscription bhav no vichar

## 7 tarikhe sharuat
`/clear` pachi lakho: "PHINX_DETAILS.md vanchi ne kaam 1 (door window) sharu karo". Pehla design nakki, pachi code, pachi test.
