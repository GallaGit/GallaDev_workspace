import { describe, expect, it } from "vitest";
import { classifyAttachment } from "./attachment-safety";

const level = (filename: string, contentType = "application/octet-stream") =>
  classifyAttachment({ filename, contentType });

describe("classifyAttachment", () => {
  it.each([
    "setup.exe", "run.js", "a.vbs", "a.bat", "a.cmd", "a.ps1", "a.scr", "a.msi",
    "disco.iso", "disco.img", "a.jar", "pagina.html", "pagina.htm", "logo.svg",
    "macro.docm", "hoja.xlsm", "slides.pptm", "SETUP.EXE",
  ])("bloquea la extensión peligrosa %s", (name) => {
    expect(level(name)).toEqual({ level: "blocked", reason: "extension" });
  });

  it("bloquea dobles extensiones", () => {
    expect(level("factura.pdf.exe")).toEqual({ level: "blocked", reason: "extension" });
    expect(level("factura.exe.pdf", "application/pdf")).toEqual({
      level: "blocked",
      reason: "double-extension",
    });
    expect(level("foto.js.png", "image/png")).toMatchObject({ level: "blocked" });
  });

  it("ignora espacios y puntos finales que esconden la extensión", () => {
    expect(level("factura.pdf.exe . ")).toMatchObject({ level: "blocked" });
    expect(level("a.exe...")).toMatchObject({ level: "blocked" });
  });

  it("bloquea caracteres de control que invierten o esconden el nombre", () => {
    expect(level("factura\u202Efdp.exe")).toEqual({
      level: "blocked",
      reason: "hidden-characters",
    });
    expect(level("a\u0000.pdf")).toMatchObject({ reason: "hidden-characters" });
  });

  it("bloquea por tipo declarado aunque la extensión parezca inocua", () => {
    expect(level("factura.pdf", "application/x-msdownload")).toEqual({
      level: "blocked",
      reason: "content-type",
    });
    expect(level("nota.txt", "text/html; charset=utf-8")).toMatchObject({
      reason: "content-type",
    });
    expect(level("img.png", "image/svg+xml")).toMatchObject({ level: "blocked" });
  });

  it("avisa con archivos comprimidos (zip, rar, 7z)", () => {
    expect(level("fotos.zip", "application/zip")).toEqual({ level: "archive" });
    expect(level("a.rar")).toEqual({ level: "archive" });
    expect(level("a.7z")).toEqual({ level: "archive" });
    expect(level("sin-extension", "application/x-7z-compressed")).toEqual({
      level: "archive",
    });
  });

  it("deja pasar documentos normales y nombres con puntos legítimos", () => {
    expect(level("factura.pdf", "application/pdf")).toEqual({ level: "ok" });
    expect(level("foto.jpg", "image/jpeg")).toEqual({ level: "ok" });
    expect(level("informe.v2.docx")).toEqual({ level: "ok" });
    expect(level("empresa.com.pdf", "application/pdf")).toEqual({ level: "ok" });
    expect(level("", "")).toEqual({ level: "ok" });
  });
});
