const formular = document.getElementById("url-form");
const campLink = document.getElementById("url-input");
const mesaj = document.getElementById("status");
const siteHost = document.getElementById("site-host");
const siteProtocol = document.getElementById("site-protocol");

function actualizeazaSite() {
    chrome.tabs.query({ active: true, currentWindow: true }, (file) => {
        const fila = file[0];

        siteHost.textContent = "—";
        siteProtocol.textContent = "—";
        document.getElementById("site-ip").textContent = "—";
        document.getElementById("site-status").textContent = "—";

        if (!fila || !fila.url) {
            siteHost.textContent = "Indisponibil";
            return;
        }

        const adresa = new URL(fila.url);

        if (adresa.protocol !== "http:" && adresa.protocol !== "https:") {
            siteHost.textContent = "Indisponibil";
            return;
        }

        siteHost.textContent = adresa.hostname;
        siteProtocol.textContent = adresa.protocol.slice(0, -1).toUpperCase();
        campLink.value = fila.url;

        const urlCurent = fila.url.split("#")[0];
        const cheie = "site_" + fila.id + "_" + encodeURIComponent(urlCurent);

        chrome.storage.session.get(cheie, (data) => {
            const site = data[cheie];

            if (site && site.url === urlCurent) {
                document.getElementById("site-ip").textContent = site.ip;
                document.getElementById("site-status").textContent = site.status;
            }
        });
    });
}

// Citește informațiile când se deschide extensia.
actualizeazaSite();

// Actualizează informațiile când pagina se încarcă.
chrome.tabs.onUpdated.addListener((tabId, schimbari) => {
    if (schimbari.status === "complete") {
        chrome.tabs.query({ active: true, currentWindow: true }, (file) => {
            if (file[0] && file[0].id === tabId) {
                actualizeazaSite();
            }
        });
    }
});

// Actualizează informațiile când sunt salvate date noi despre site.
chrome.storage.onChanged.addListener((schimbari, zona) => {
    if (zona === "session") {
        actualizeazaSite();
    }
});

formular.addEventListener("submit", (e) => {
    e.preventDefault();

    let link = campLink.value.trim();

    if (!link.includes("://")) {
        link = "https://" + link;
    }

    try {
        const adresa = new URL(link);

        if (adresa.protocol !== "http:" && adresa.protocol !== "https:") {
            mesaj.textContent = "Introdu o adresă HTTP sau HTTPS.";
            return;
        }

        if (!adresa.hostname.includes(".")) {
            adresa.hostname += ".com";
        }

        chrome.tabs.update({ url: adresa.href });
    } catch (eroare) {
        mesaj.textContent = "Adresa introdusă nu este validă.";
    }
});

const listaCereri = document.getElementById("lista-cereri");

const campFiltru = document.getElementById("filtru");

let coloanaSortare = null;
let sortareCrescatoare = true;

function formateazaSemnalUrl(cerere) {
    const evaluare = cerere.evaluare;

    if (
        !evaluare ||
        evaluare.status !== "ok" ||
        !Number.isFinite(evaluare.score)
    ) {
        return "fara_semnal (neevaluat)";
    }

    const scor = evaluare.score.toFixed(3);
    let rezultat;

    if (evaluare.state === "below_threshold") {
        rezultat = "sub_prag: " + scor;
    } else if (evaluare.state === "suspect") {
        rezultat = "suspicios: " + scor;
    } else if (evaluare.state === "likely_malicious") {
        rezultat = "risc_ridicat: " + scor;
    } else {
        return "fara_semnal (neevaluat)";
    }

    if (cerere.tip !== "main_frame" && cerere.tip !== "sub_frame") {
        rezultat += " (experimental)";
    }

    return rezultat;
}

function afiseazaCereri() {
    chrome.tabs.query({ active: true, currentWindow: true }, (file) => {
        const fila = file[0];

        if (!fila) return;

        const cheie = "cereri_" + fila.id;

        const cheieStatistici = "statistici_" + fila.id;

        chrome.storage.local.get([cheie, cheieStatistici], (data) => {
            const cereri = data[cheie] || [];

            if (coloanaSortare) {
                cereri.sort((a, b) => {
                    let valoareA = a[coloanaSortare];
                    let valoareB = b[coloanaSortare];

                    if (coloanaSortare === "scorModel") {
                        valoareA = a.evaluare?.status === "ok" &&
                            Number.isFinite(a.evaluare.score)
                            ? a.evaluare.score
                            : null;

                        valoareB = b.evaluare?.status === "ok" &&
                            Number.isFinite(b.evaluare.score)
                            ? b.evaluare.score
                            : null;
                    }

                    // Valorile lipsă rămân la sfârșit.
                    if (valoareA == null && valoareB == null) return 0;
                    if (valoareA == null) return 1;
                    if (valoareB == null) return -1;

                    const rezultat = coloanaSortare === "scorModel"
                        ? valoareA - valoareB
                        : String(valoareA).localeCompare(
                            String(valoareB),
                            undefined,
                            { numeric: true, sensitivity: "base" }
                        );

                    return sortareCrescatoare ? rezultat : -rezultat;
                });
            }

            const statistici = data[cheieStatistici];

            const numar = statistici ? statistici.numar : 0;
            const durata = statistici && statistici.durata !== null
                ? statistici.durata.toFixed(2)
                : "—";

            document.getElementById("statistici").textContent =
                numar + " requests | " + durata + " seconds";

            listaCereri.innerHTML = "";

            for (const cerere of cereri) {
                
                // Ignorăm cererile salvate în formatul vechi.
                if (typeof cerere === "string") continue;

                const textFiltru = campFiltru.value.trim().toLowerCase();

                // Separăm filtrele după spații.
                const filtre = textFiltru.split(/\s+/).filter(Boolean);

                const sePotriveste = filtre.every((filtru) => {
                    const pozitieSeparator = filtru.indexOf(":");

                    let categorie = "";
                    let cautare = filtru;

                    if (pozitieSeparator !== -1) {
                        categorie = filtru.slice(0, pozitieSeparator);
                        cautare = filtru.slice(pozitieSeparator + 1);
                    }

                    let valoare;

                    switch (categorie) {
                        case "nr":
                            valoare = String(cerere.nr ?? "");
                            break;

                        case "id":
                            valoare = String(cerere.id);
                            break;

                        case "domain":
                            valoare = String(cerere.domeniu);
                            break;

                        case "name":
                            valoare = String(cerere.nume);
                            break;

                        case "method":
                            valoare = String(cerere.metoda);
                            break;

                        case "status":
                            valoare = String(cerere.status);
                            break;

                        case "type":
                            valoare = String(cerere.tip);
                            break;

                        case "time":
                            valoare = cerere.timp === null ? "—" : String(cerere.timp);
                            break;

                        case "signal":
                            valoare = formateazaSemnalUrl(cerere);
                            break;

                        default:
                            cautare = filtru;
                            valoare = [
                                cerere.nr,
                                cerere.id,
                                cerere.domeniu,
                                cerere.nume,
                                cerere.metoda,
                                cerere.status,
                                cerere.tip,
                                cerere.timp === null ? "—" : cerere.timp + " ms",
                                formateazaSemnalUrl(cerere)
                            ].join(" ");
                    }

                    return valoare.toLowerCase().includes(cautare);
                });

                if (!sePotriveste) {
                    continue;
                }

                const rand = document.createElement("tr");

                const rezultatModel = formateazaSemnalUrl(cerere);

                if ((typeof cerere.status === "number" && cerere.status >= 400) || typeof cerere.status === "string") {
                    rand.classList.add("cerere-eroare");
                }

                const valori = [
                    cerere.nr ?? "—",
                    cerere.id,
                    cerere.domeniu,
                    cerere.nume,
                    cerere.metoda,
                    cerere.status,
                    cerere.tip,
                    cerere.timp === null ? "—" : cerere.timp + " ms",
                    rezultatModel
                ];

                valori.forEach((valoare, index) => {
                    const celula = document.createElement("td");
                    celula.textContent = valoare;

                    // Ultima celulă conține rezultatul modelului.
                    if (
                        index === valori.length - 1 &&
                        cerere.evaluare?.status === "ok" &&
                        Number.isFinite(cerere.evaluare.score)
                    ) {
                        const evaluare = cerere.evaluare;

                        if (evaluare.thresholds) {
                            celula.title =
                                "Model: " + evaluare.model_version + "\n" +
                                "Scor: " + evaluare.score.toFixed(6) + "\n" +
                                "LightGBM: " + (evaluare.componente?.lightgbm?.toFixed(6) ?? "—") + "\n" +
                                "N-grame: " + (evaluare.componente?.ngrame?.toFixed(6) ?? "—") + "\n" +
                                "Prag suspicios: " + evaluare.thresholds.suspect.toFixed(6) + "\n" +
                                "Prag risc ridicat: " + evaluare.thresholds.likely_malicious.toFixed(6);
                        }

                        if (cerere.evaluare.state === "below_threshold") {
                            celula.classList.add("semnal-sub-prag");
                        } else if (cerere.evaluare.state === "suspect") {
                            celula.classList.add("semnal-suspect");
                        } else if (cerere.evaluare.state === "likely_malicious") {
                            celula.classList.add("semnal-risc-ridicat");
                        }
                    }

                    rand.appendChild(celula);
                });

                listaCereri.appendChild(rand);
            }
        });
    });
}

// Afișează cererile când se deschide extensia.
afiseazaCereri();

campFiltru.addEventListener("input", afiseazaCereri);

// Actualizează lista când se salvează cereri noi.
chrome.storage.onChanged.addListener((schimbari, zona) => {
    if (zona === "local") {
        afiseazaCereri();
    }
});

const butonRefresh = document.getElementById("refresh");

butonRefresh.addEventListener("click", () => {
    chrome.tabs.reload();
});

const tabel = document.getElementById("tabel-cereri");
const antete = tabel.querySelectorAll("th");
const coloane = tabel.querySelectorAll("col");

const campuriSortare = [
    "nr",
    "id",
    "domeniu",
    "nume",
    "metoda",
    "status",
    "tip",
    "timp",
    "scorModel"
];

antete.forEach((antet, index) => {
    antet.addEventListener("click", (e) => {
        // Nu sortăm când utilizatorul redimensionează coloana.
        if (e.target.closest(".redimensionare")) return;

        if (index >= campuriSortare.length) return;

        const camp = campuriSortare[index];
        

        if (coloanaSortare === camp) {
            sortareCrescatoare = !sortareCrescatoare;
        } else {
            coloanaSortare = camp;
            sortareCrescatoare = true;
        }

        for (const element of antete) {
            element.removeAttribute("aria-sort");
        }

        antet.setAttribute(
            "aria-sort",
            sortareCrescatoare ? "ascending" : "descending"
        );

        afiseazaCereri();
    });
});

antete.forEach((antet, index) => {
    const maner = document.createElement("span");
    maner.classList.add("redimensionare");
    antet.appendChild(maner);

    maner.addEventListener("pointerdown", (e) => {
        e.preventDefault();

        const pozitieStart = e.clientX;
        const latimeStart = antet.getBoundingClientRect().width;
        const latimeTabelStart = tabel.getBoundingClientRect().width;

        maner.setPointerCapture(e.pointerId);

        function redimensioneaza(event) {
            const diferenta = event.clientX - pozitieStart;
            const latimeNoua = Math.max(50, latimeStart + diferenta);
            const modificare = latimeNoua - latimeStart;

            coloane[index].style.width = latimeNoua + "px";
            tabel.style.width = (latimeTabelStart + modificare) + "px";
        }

        function opreste() {
            maner.removeEventListener("pointermove", redimensioneaza);
            maner.removeEventListener("pointerup", opreste);
            maner.removeEventListener("pointercancel", opreste);
        }

        maner.addEventListener("pointermove", redimensioneaza);
        maner.addEventListener("pointerup", opreste);
        maner.addEventListener("pointercancel", opreste);
    });
});

const butonClear = document.getElementById("clear");

butonClear.addEventListener("click", () => {
    chrome.tabs.query({ active: true, currentWindow: true }, (file) => {
        const fila = file[0];

        if (!fila) return;

        chrome.runtime.sendMessage({
            actiune: "clear",
            tabId: fila.id
        });
    });
});

const butonExport = document.getElementById("export-csv");
const formatExport = document.getElementById("format-export");

butonExport.addEventListener("click", async () => {
    try {
        const file = await chrome.tabs.query({
            active: true,
            currentWindow: true
        });

        const fila = file[0];

        if (!fila) {
            mesaj.textContent = "Nu am putut identifica fila curentă.";
            return;
        }

        const cheieCereri = "cereri_" + fila.id;
        const date = await chrome.storage.local.get(cheieCereri);

        const cereri = (date[cheieCereri] || [])
            .filter((cerere) => typeof cerere !== "string");

        if (cereri.length === 0) {
            mesaj.textContent = "Nu există cereri de exportat.";
            return;
        }

        const format = formatExport.value;
        let continut;
        let tipFisier;

        if (format === "json") {
            continut = JSON.stringify(cereri, null, 2);
            tipFisier = "application/json;charset=utf-8";
        } else {
            const antet = [
                "Nr.",
                "ID",
                "Request domain",
                "Request name",
                "Method",
                "Status",
                "Type",
                "Time (ms)",
                "URL Signal"
            ];

            const randuri = cereri.map((cerere) => [
                cerere.nr,
                cerere.id,
                cerere.domeniu,
                cerere.nume,
                cerere.metoda,
                cerere.status,
                cerere.tip,
                cerere.timp,
                formateazaSemnalUrl(cerere)
            ]);

            function valoareCSV(valoare) {
                let text = String(valoare ?? "");

                if (/^[\s]*[=+\-@]/.test(text)) {
                    text = "'" + text;
                }

                if (/[",\r\n]/.test(text)) {
                    return '"' + text.replace(/"/g, '""') + '"';
                }

                return text;
            }

            continut = "\uFEFF" + [antet, ...randuri]
                .map((rand) => rand.map(valoareCSV).join(","))
                .join("\r\n");

            tipFisier = "text/csv;charset=utf-8";
        }

        const fisier = new Blob([continut], { type: tipFisier });

        const adresaFisier = await new Promise((resolve, reject) => {
            const cititor = new FileReader();

            cititor.onload = () => resolve(cititor.result);
            cititor.onerror = () => reject(cititor.error);
            cititor.readAsDataURL(fisier);
        });

        await chrome.downloads.download({
            url: adresaFisier,
            filename: "cereri." + format,
            saveAs: true
        });
    } catch (eroare) {
        console.error("Eroare la export:", eroare);
        mesaj.textContent = "Nu s-a putut crea exportul.";
    }
});