# Kalendar Narodne skupštine u Outlooku

Svakog jutra preuzima kalendar sa sajta Narodne skupštine (parlament.gov.rs) i pravi po jedan kalendar (ICS) za svaku karticu: **Svi događaji, Zasedanja, Odbori, Predsednik, Ostalo**. Uz to objavljuje stranicu na kojoj svako jednim klikom može da se pretplati u Outlooku, Google kalendaru ili na iPhoneu. Sve radi besplatno na GitHubu.

## Postavljanje (jednom, oko 10 minuta)

1. Na github.com napravi nalog ako ga nemaš, pa **New repository**. Na primer `skupstina-kalendar`, tip **Public** (GitHub Pages je besplatan za javne repozitorijume).
2. Otpremi fajlove:
   1. U praznom repozitorijumu klikni **uploading an existing file**, prevuci `build.mjs`, `index.html`, `og-image.png` i `README.md`, pa klikni zeleno **Commit changes**.
   2. Folder `.github` se obično ne prevuče, jer je na Macu i Windowsu skriven. Njega napravi ručno. Na glavnoj stranici repozitorijuma (kartica **Code**) klikni **Add file → Create new file**. To dugme se pojavljuje tek kad u repozitorijumu postoji bar jedan fajl, pa zato prvo ide korak 2.1.
   3. U polje za ime upiši tačno `.github/workflows/azuriraj.yml`. Kad otkucaš `/`, GitHub deo ispred njega pretvara u folder, i tako treba.
   4. U veliko polje nalepi ceo tekst ispod. To je sadržaj fajla `azuriraj.yml`, a ovde je prepisan zato što je folder `.github` skriven i obično se ne vidi.

      ```yaml
      name: Ažuriranje skupštinskog kalendara

      on:
        schedule:
          # svakog dana u 04:43 UTC (05:43 zimi / 06:43 leti po beogradskom vremenu)
          - cron: "43 4 * * *"
        workflow_dispatch: {}   # ručno pokretanje iz kartice Actions
        push:
          branches: [main]

      permissions:
        contents: read
        pages: write
        id-token: write

      concurrency:
        group: pages
        cancel-in-progress: true

      jobs:
        build-and-deploy:
          runs-on: ubuntu-latest
          environment:
            name: github-pages
            url: ${{ steps.deployment.outputs.page_url }}
          steps:
            - uses: actions/checkout@v4
            - uses: actions/setup-node@v4
              with:
                node-version: 20
            - name: Preuzmi kalendar i napravi ICS fajlove
              run: node build.mjs
            - uses: actions/configure-pages@v5
            - uses: actions/upload-pages-artifact@v3
              with:
                path: public
            - id: deployment
              uses: actions/deploy-pages@v4
      ```
   5. Klikni **Commit changes…**, pa u prozoru koji se otvori opet **Commit changes**.
3. **Settings → Pages → Build and deployment → Source: GitHub Actions.**
4. Pokreni prvo preuzimanje:
   1. Klikni karticu **Actions u gornjem meniju** repozitorijuma, u redu sa Code, Issues, Pull requests. Nemoj ići na *Settings → Actions → Runners*: runneri su mašine koje GitHub daje besplatno i tu ništa ne podešavaš.
   2. Levo izaberi **Ažuriranje skupštinskog kalendara**, pa desno klikni **Run workflow** i u prozorčiću opet zeleno **Run workflow**.
   3. Posle 1–2 minuta pojavi se zelena kvačica ✅. U spisku može već postojati jedno pokretanje, jer se workflow sam pokrene kad sačuvaš fajl.
   4. Ako se pojavi crveni ✖, klikni na to pokretanje, pa na **build-and-deploy**, i pročitaj poruku o grešci.
5. Klikni na uspešno pokretanje. Ispod **build-and-deploy** je link stranice, oblika `https://TVOJE-IME.github.io/skupstina-kalendar/`.
6. Otvori tu stranicu i klikni **Outlook (posao/škola)** ili **Outlook.com (lični)** pored kartica koje želiš. Link stranice možeš da podeliš na Twitteru/X ili LinkedInu.

Od tada se kalendar sam osvežava svakog dana oko 5:43 (zimi), odnosno 6:43 (leti) po beogradskom vremenu.

## Kako radi

- Sajt Skupštine učitava kalendar preko adrese `php/calendar/calendar_ajax.php`, koja za zadati period vraća događaje već razvrstane po karticama. Skripta najpre otvori stranicu kalendara da bi dobila kolačić sesije, jer bez njega sajt vraća prazan spisak. Zatim uzima događaje od 30 dana unazad do 90 dana unapred, mesec po mesec.
- Vreme se čita iz najave („10.00 – …“). Kraj događaja sajt ne navodi, pa svaki događaj traje sat vremena. Najave bez tačnog vremena („nakon sednice Odbora – …“) prikazuju se kao celodnevne i ne zauzimaju vreme u kalendaru.
- Mesto se uzima iz zagrade na kraju najave, a link ka dokumentu najave upisuje se u opis događaja.
- Ako skripta ne pronađe nijedan događaj (na primer, ako sajt promeni format), pokretanje se prekida sa greškom i ostaju poslednji ispravni kalendari. GitHub tada šalje mejl o neuspelom pokretanju.

## Podešavanja (u `build.mjs`)

| Šta | Gde | Podrazumevano |
|---|---|---|
| Koliko dana unazad | `DAYS_BACK` | 30 |
| Koliko dana unapred | `DAYS_AHEAD` | 90 |
| Trajanje događaja bez kraja | `DEFAULT_MINUTES` | 60 |
| Vreme pokretanja | `cron` u `.github/workflows/azuriraj.yml` (UTC) | `43 4 * * *` |
| Kartice i šifre kategorija | `TABS` | kao na sajtu |

## Prikaz linka na društvenim mrežama

Slika `og-image.png` i oznake na vrhu `index.html` određuju kako link izgleda kad se podeli na Twitteru/X, LinkedInu, Facebooku ili Viberu. Ako repozitorijum preuzimaš za sebe, u `index.html` zameni `mimamaric` svojim GitHub imenom (u tri reda koja počinju sa `<meta`), jer mreže traže punu adresu slike.

## Ograničenja

- Outlook sam određuje koliko često osvežava pretplaćene kalendare, obično na nekoliko sati. Nova najava može da stigne kasnije nego na sajtu.
- GitHub pauzira zakazana pokretanja u repozitorijumu u kome 60 dana nije bilo nikakve promene. Tada je dovoljno kliknuti **Enable workflow** u kartici Actions.
- Ovo je nezvaničan servis. Podaci su javni, a skripta sajtu šalje najviše nekoliko zahteva dnevno.
