# ELISA-rapport

Maakt van de export van een plate reader een ELISA-verslag: kalibratielijn, tabellen, figuren en de tekst over de berekening, als Word- en Excel-bestand.

*English: turns a plate reader export into a finished ELISA report (standard curve, tables, figures, Word and Excel), offline in your browser. Use the English button at the top right.*

<!-- screenshots:start -->
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/overview-dark.png"><img src="docs/screenshots/overview.png" alt="Het voorbeeld in ELISA-rapport: links de plaat, rechts het verslag" width="1200"></picture>
<!-- screenshots:end -->

## Gebruiken

1. Download `Elisa-Report.html` bij [Releases](../../releases/latest).
2. Dubbelklik op het bestand. Het opent in je browser.
3. Sleep de export van de plate reader in het venster.
4. Sleep over de wells en geef aan wat erin zit: standaard, blanco, monster of controle. Staat de indeling al in de export, dan is dit ingevuld.
5. Sla het verslag op als Word- of Excel-bestand.

Installeren is niet nodig. Op het startscherm staat een verzonnen voorbeeld.

## Wat het kan

- Leest exports (`.xlsx`, `.csv`, `.txt`) van onder andere Gen5, Tecan, BMG, SoftMax Pro, SkanIt en EnVision. Een plaat of indeling uit Excel plakken kan ook.
- Trekt de referentiegolflengte en de blanco af.
- Berekent de kalibratielijn als vier- of vijfparameter logistische curve (4PL, 5PL), rechte lijn of log-log-lijn, met of zonder weging. Je kunt ze naast elkaar vergelijken.
- Werkt ook voor een competitieve ELISA, waarbij een hoog signaal een lage concentratie betekent.
- Rekent monsters terug met hun verdunning, ook als één monster in meerdere verdunningen op de plaat staat.
- Geeft `> 500` of `< 7,8` als een monster buiten de standaarden valt, in plaats van een doorgerekend getal.
- Meldt een hoge CV, standaarden die slecht terugrekenen, te weinig standaarden en een signaal dat bij de hoogste standaard weer daalt.
- Laat je een well weglaten met een reden. Die reden komt in het verslag.
- Maakt een figuur per monster of per groep, met gemiddelde en standaarddeviatie. Figuren zijn los op te slaan als PNG of SVG.

## Internet en updates

Je bestanden blijven op je eigen computer. Zodra je een bestand opent, blokkeert de browser elke verbinding. Het programma kijkt hoogstens één keer per dag bij GitHub of er een nieuwe versie is; uitzetten kan bij *Uitleg*. Met *Bijwerken* vervangt het zichzelf in Chrome en Edge. In andere browsers download je zo het nieuwe bestand.

*Feedback geven op GitHub* (bij *Uitleg*) opent een bericht met alleen de naam en versie van dit programma, je browser en de taal ingevuld. Je leest het na en verstuurt het zelf.

## Waar je op moet letten

- Het protocol van je kit of lab gaat voor. Neem daaruit het model, de weging en de grenzen over.
- De standaardinstelling is 4PL zonder weging. [Findlay en Dillard (2007)](https://doi.org/10.1208/aapsj0902029) noemen 4PL het referentiemodel, 5PL geschikt voor asymmetrische curves, en schrijven dat weging de curve meestal verbetert.
- De grenzen (terugvinding 100 ± 20%, laagste en hoogste standaard ± 25%, CV 20%, minstens zes standaarden) komen uit richtlijnen voor geneesmiddelonderzoek: de [Japanse richtlijn voor ligand-binding assays](https://www.pmda.go.jp/files/000272384.pdf) en ICH M10. Een kit kan andere grenzen hebben.
- Een standaard met concentratie 0 telt niet mee in de curve, zoals ICH M10 voor blanco's voorschrijft. Gen5 rekende de nulstandaard in de bekeken exports wel mee. Vink dat aan als je dezelfde uitkomst wilt.
- Er is geen statistische toets tussen groepen.
- Oude Excel-bestanden (`.xls`) en eigen bestanden van de software (`.xpt`, `.skax`) kan het niet lezen.

### Waarop het is getest

**Tegen SciPy.** 211 datasets: de 11 platen van de [DNase-ELISA uit R](https://stat.ethz.ch/R-manual/R-devel/library/datasets/html/DNase.html) en 200 verzonnen curves, elk met vier modellen en verschillende wegingen. Grootste relatieve verschil in de teruggerekende concentratie: 0,000002% bij 4PL en 0,0005% bij 5PL.

**Tegen Gen5 zelf.** Openbare exports uit [allotropy](https://github.com/Benchling-Open-Source/allotropy) waarin Gen5 de concentraties al had berekend, per well en binnen het bereik van de standaarden:

| Export | Model | Wells | Mediaan verschil | Grootste verschil |
|---|---|---:|---:|---:|
| Fluorescamine | 4PL | 85 | < 0,001% | 0,001% |
| Lowry | lineair, met nul | 83 | < 0,001% | 0,003% |
| AlphaLISA | 4PL, met nul | 44 | 0,009% | 0,18% |
| Kinetische meting, Mean V | 4PL, met nul | 73 | 0,002% | 1,1% |
| Kinetische meting, integraal | 4PL, met nul | 35 | 0,02% | 6,2% |
| Eindpunt, 5 platen | lineair | 450 | 0,02 tot 0,04% | ongeveer 7% |
| Eindpunt, filter | lineair | 67 | 78% | 277% |

De verschillen van enkele procenten zitten bij de laagste standaarden, waarschijnlijk doordat de export afgeronde waarden bevat. **De laatste export komt niet overeen.** Gen5 gebruikte daar een andere lijn dan uit de standaarden in het bestand volgt. De oorzaak is niet gevonden; in de indeling van dat bestand ontbreken rijen.

Deze exports staan niet in deze repository. De interface is getest in Chromium, het Word-bestand in LibreOffice en het Excel-bestand met openpyxl. Niet getest: Firefox, Safari, Microsoft Word en Excel zelf, en een export van een Nederlandse opleiding of stageplek.

### Andere programma's

[Labkit](https://github.com/svgbml/labkit_public) heeft een ELISA-pagina voor een geplakte plaat en [Plaatlezer](https://github.com/svgbml/plate-reader-converter) maakt van een export alleen een tabel. Buiten deze reeks bestaan onder andere [MyAssays](https://www.myassays.com/) en de software van de plate reader zelf.

## Voor ontwikkelaars

Gemaakt in gewone JavaScript, omdat het zo één bestand is dat op elke computer met een dubbelklik opent, ook waar je niets mag installeren. Er zijn geen dependencies. `read.js` en `plate.js` lezen de export en komen uit Plaatlezer. `elisa.js` rekent, `figure.js` tekent, `report.js` stelt het verslag samen en `office.js` schrijft Word en Excel. `app.js` is de interface, `text.js` bevat de teksten en `example.js` het verzonnen voorbeeld. De bestanden die met `kit` beginnen zijn in elke tool uit [tool-starter](https://github.com/svgbml/tool-starter) hetzelfde.

```
node --test       # tests
node build.js     # maakt dist/Elisa-Report.html
node look.js      # opent het programma in een browser en maakt schermafbeeldingen (heeft Playwright nodig)
```

Nieuwe versie uitbrengen: verhoog `version` in `tool.js`, pas `release-notes.md` aan en start bij *Actions* de workflow *Release*. Die maakt de release en zet het programma op de branch `program`, waar de updater kijkt.
