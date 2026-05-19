const express = require('express');
const PDFDocument = require('pdfkit');
const fs = require('fs');
const path = require('path');
const archiver = require('archiver');
const { LIST_UKM, LIST_DOSEN, LIST_HIMA } = require('./data_ukm');

const app = express();
app.use(express.urlencoded({ extended: true }));
app.use(express.static('public'));

function splitNamaDanTag(nama) {
    const match = String(nama || "").match(/^(.*?)(?:\s*\(([^)]+)\))?\s*$/);
    return { namaBersih: (match?.[1] || "").trim(), tag: (match?.[2] || "").trim() };
}

function getSapaanDosen(penerima) {
    if (penerima?.gender === "L") return "Bapak";
    if (penerima?.gender === "P") return "Ibu";
    return "Bapak/Ibu";
}

function getAfiliasiDosen(penerima) {
    const { namaBersih } = splitNamaDanTag(penerima?.nama);

    if (namaBersih === "Muhammad Akbar Maulana, S.Kom., M.Kom.") {
        return "Kepala Program Studi Teknik Informatika";
    }
    if (namaBersih === "Joko Susilo, S.Kom., M.M., M.Kom.") {
        return "Kepala Program Studi Sistem Informasi";
    }
    if (namaBersih === "Dr. Ir. Hisar Sirait, M.A.") {
        return "Rektor Institut Bisnis dan Informatika Kwik Kian Gie";
    }

    return "Dosen Institut Bisnis dan Informatika Kwik Kian Gie";
}

function applyAtToken(isiSurat, pengganti) {
    const text = String(isiSurat || "");
    if (!text.includes("@")) return text;
    return text.replace(/(^|[\s([{"'“])@(?=($|[\s)\]}",'.;:!?”]))/g, `$1${pengganti}`);
}

function parseItalicSegments(text) {
    const s = String(text || "");
    const parts = [];
    let i = 0;
    let start = 0;
    while (i < s.length) {
        if (s[i] !== "_") {
            i += 1;
            continue;
        }

        const j = s.indexOf("_", i + 1);
        if (j === -1) break;

        if (i > start) parts.push({ text: s.slice(start, i), italic: false });

        const italicText = s.slice(i + 1, j);
        if (italicText.length === 0) {
            parts.push({ text: "_", italic: false });
        } else {
            parts.push({ text: italicText, italic: true });
        }

        i = j + 1;
        start = i;
    }

    if (start < s.length) parts.push({ text: s.slice(start), italic: false });
    if (parts.length === 0) return [{ text: s, italic: false }];
    return parts;
}

function renderTextWithItalics(doc, text, x, y, options) {
    const segments = parseItalicSegments(text);
    if (segments.length === 1 && !segments[0].italic) {
        doc.font('Times-Roman').text(segments[0].text || " ", x, y, options);
        return;
    }

    const baseOptions = { ...options };
    for (let idx = 0; idx < segments.length; idx += 1) {
        const seg = segments[idx];
        const isLast = idx === segments.length - 1;

        const segOptions = {
            ...baseOptions,
            continued: !isLast,
            indent: idx === 0 ? (baseOptions.indent || 0) : 0
        };

        const font = seg.italic ? 'Times-Italic' : 'Times-Roman';
        if (idx === 0) doc.font(font).text(seg.text || " ", x, y, segOptions);
        else doc.font(font).text(seg.text || " ", segOptions);
    }
}

// 1. Parameter nomorSurat ditambahkan, default value 1 jika tidak dioper
function generatePDFStream(data, penerima, isiSurat, pakaiYth = true, jenisPenerima = "umum", dresscode = null, nomorSurat = 1) {
    const doc = new PDFDocument({ size: 'LETTER', margin: 72 });
    const fontReg = 'Times-Roman';
    const fontBold = 'Times-Bold';
    const marginKiri = 72;
    const lebarKertas = 612;

    if (fs.existsSync('./images/header.png')) {
        doc.image('./images/header.png', 0, 20, { width: lebarKertas });
        doc.moveDown(4.5); 
    } else { doc.moveDown(5); }

    doc.moveDown(1);
    doc.font(fontReg).fontSize(12);
    doc.text(`Jakarta, ${data.tanggal}`, 72, doc.y, { align: 'right', width: 468 });
    doc.moveDown(1);

    // 2. Format nomor surat diletakkan setelah 'doc' diinisialisasi
    const formattedNo = String(nomorSurat).padStart(3, '0');
    const yAwalSurat = doc.y;
    const xTitikDua = 150;
    
    doc.text("No", marginKiri, yAwalSurat, { lineGap: 0 });
    // Penomoran sekuensial yang benar
    doc.text(`: ${formattedNo}/${data.kode_seminar}/${data.bulan_romawi}/2025`, xTitikDua, yAwalSurat, { lineGap: 0 });
    doc.text("Lampiran", marginKiri, yAwalSurat + 15, { lineGap: 0 });
    doc.text(": -", xTitikDua, yAwalSurat + 15, { lineGap: 0 });
    doc.font(fontReg).text("Perihal", marginKiri, yAwalSurat + 30, { lineGap: 0 });
    doc.font(fontReg).text(`: ${data.perihal}`, xTitikDua, yAwalSurat + 30, { lineGap: 0 });
    doc.moveDown(1.5);

    const teksKepada = pakaiYth ? "Kepada Yth." : "Kepada";
    doc.font(fontReg).text(teksKepada, marginKiri, doc.y, { lineGap: 0 });
    
    if (jenisPenerima === "dosen") {
        const { namaBersih } = splitNamaDanTag(penerima?.nama);
        const namaTampil = `${getSapaanDosen(penerima)} ${namaBersih}`;
        doc.font(fontBold).text(namaTampil, marginKiri, doc.y, { lineGap: 0 });

        const afiliasi = getAfiliasiDosen(penerima);
        if (afiliasi) doc.font(fontReg).text(afiliasi, marginKiri, doc.y, { lineGap: 0 });
    } else {
        doc.font(fontBold).text(penerima.nama, marginKiri, doc.y, { lineGap: 0 });
        doc.font(fontReg).text("Institut Bisnis dan Informatika Kwik Kian Gie", marginKiri, doc.y, { lineGap: 0 });
    }
    doc.text("di Tempat", marginKiri, doc.y, { lineGap: 0 });
    doc.moveDown(1.5);

    doc.text("Dengan hormat,", marginKiri, doc.y);
    doc.moveDown(1);

    let isiSuratFinal = isiSurat || " ";
    if (jenisPenerima === "dosen") {
        isiSuratFinal = applyAtToken(isiSuratFinal, getSapaanDosen(penerima));
    } else if (jenisPenerima === "ukm" || jenisPenerima === "hima") {
        isiSuratFinal = applyAtToken(isiSuratFinal, penerima?.nama || "");
    }

    renderTextWithItalics(doc, isiSuratFinal || " ", marginKiri, doc.y, {
        align: 'justify', indent: 30, lineGap: 0, width: 468
    });
    
    doc.moveDown(0.5);
    const yDetail = doc.y;
    doc.text("Hari/Tanggal", 105, yDetail, { lineGap: 0 });
    doc.text(`: ${data.waktu_tgl}`, 200, yDetail, { lineGap: 0 });
    doc.text("Waktu", 105, yDetail + 15, { lineGap: 0 });
    doc.text(`: ${data.jam}`, 200, yDetail + 15, { lineGap: 0 });
    doc.text("Tempat", 105, yDetail + 30, { lineGap: 0 });
    doc.text(`: ${data.tempat}`, 200, yDetail + 30, { lineGap: 0 });

    const dresscodeFinal = String(dresscode || "").trim();
    if ((jenisPenerima === "hima" || jenisPenerima === "ukm") && dresscodeFinal) {
        doc.text("Dresscode", 105, yDetail + 45, { lineGap: 0 });
        doc.text(`: ${dresscodeFinal}`, 200, yDetail + 45, { lineGap: 0 });
        doc.y = yDetail + 60;
    } else {
        doc.y = yDetail + 45;
    }
    doc.moveDown(1.5);

    doc.text("Demikian surat undangan ini kami sampaikan. Atas perhatian dan kehadirannya kami ucapkan terima kasih.", marginKiri, doc.y, {
        align: 'justify', indent: 30, lineGap: 0, width: 468
    });
    doc.moveDown(1.5);

    doc.text("Hormat kami,", marginKiri, doc.y, { align: 'center', width: 468 });
    if (fs.existsSync('./images/footer_ttd.png')) {
        doc.image('./images/footer_ttd.png', 72, doc.y + 5, { width: 468 });
    } else {
        doc.moveDown(4);
        doc.font(fontBold).text("Lee Hyo Rie", 100, doc.y, { width: 150, align: 'center' });
        doc.text("Chelsea Widjaya", 350, doc.y - 14, { width: 150, align: 'center' });
    }

    doc.end();
    return doc;
}

function cleanFileName(name) {
    return name.replace(/[/\\?%*:|"<>.,()]/g, '').replace(/\s+/g, '_');
}

app.post('/download-all', async (req, res) => {
    try {
        const archive = archiver('zip', { zlib: { level: 9 } });
        res.attachment('Surat_Humas_Final.zip');
        archive.pipe(res);

        // 3. Deklarasi currentNomor HANYA SATU KALI di awal
        let currentNomor = parseInt(req.body.nomor_awal, 10) || 1;

        // UKM
        if (req.body.isi_ukm && req.body.isi_ukm.trim() !== "") {
            const pakaiDresscode = !!req.body.pakai_dresscode;
            const dresscode = pakaiDresscode ? (req.body.dresscode || "") : "";
            for (const item of LIST_UKM) {
                // Dioperkan currentNomor++, angka bertambah otomatis
                const doc = generatePDFStream(req.body, item, req.body.isi_ukm, false, "ukm", dresscode, currentNomor++);
                archive.append(doc, { name: `UKM/Surat_${cleanFileName(item.nama)}.pdf` });
            }
        }

        // DOSEN
        if (req.body.isi_dosen && req.body.isi_dosen.trim() !== "") {
            for (const item of LIST_DOSEN) {
                // Dioperkan currentNomor++, angka melanjutkan hitungan terakhir dari UKM
                const doc = generatePDFStream(req.body, item, req.body.isi_dosen, true, "dosen", null, currentNomor++);
                archive.append(doc, { name: `DOSEN/Surat_${cleanFileName(item.nama)}.pdf` });
            }
        }

        // HIMA
        if (req.body.isi_hima && req.body.isi_hima.trim() !== "") {
            const pakaiDresscode = !!req.body.pakai_dresscode;
            const dresscode = pakaiDresscode ? (req.body.dresscode || "") : "";
            for (const item of LIST_HIMA) {
                // Dioperkan currentNomor++, angka melanjutkan hitungan terakhir dari Dosen
                const doc = generatePDFStream(req.body, item, req.body.isi_hima, false, "hima", dresscode, currentNomor++);
                archive.append(doc, { name: `HIMA/Surat_${cleanFileName(item.nama)}.pdf` });
            }
        }

        await archive.finalize();
    } catch (err) {
        res.status(500).send("Terjadi Kesalahan: " + err.message);
    }
});

app.listen(3000, () => console.log('Sistem Humas Aktif di http://localhost:3000'));