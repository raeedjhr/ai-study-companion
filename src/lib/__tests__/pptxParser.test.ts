import { describe, it, expect } from "vitest";
import JSZip from "jszip";
import { parsePptxData } from "../pptxParser";

async function buildTestPptx(): Promise<Buffer> {
  const zip = new JSZip();

  zip.file(
    "ppt/presentation.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
    <p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
      <p:sldIdLst>
        <p:sldId id="256" r:id="rId1"/>
        <p:sldId id="257" r:id="rId2"/>
        <p:sldId id="258" r:id="rId3"/>
      </p:sldIdLst>
    </p:presentation>`
  );

  zip.file(
    "ppt/_rels/presentation.xml.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
    <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
      <Relationship Id="rId1" Type="slide" Target="slides/slide1.xml"/>
      <Relationship Id="rId2" Type="slide" Target="slides/slide2.xml"/>
      <Relationship Id="rId3" Type="slide" Target="slides/slide3.xml"/>
    </Relationships>`
  );

  // Slide 1: Title + Bullets + Table + Speaker Notes
  zip.file(
    "ppt/slides/slide1.xml",
    `<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
      <p:cSld><p:spTree>
        <p:sp>
          <p:nvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr>
          <p:txBody><a:p><a:r><a:t>Regression Overview</a:t></a:r></a:p></p:txBody>
        </p:sp>
        <p:sp>
          <p:txBody>
            <a:p><a:r><a:t>Simple linear model y = a + bx</a:t></a:r></a:p>
            <a:p><a:r><a:t>Residuals measure prediction error</a:t></a:r></a:p>
          </p:txBody>
        </p:sp>
        <a:tbl>
          <a:tr>
            <a:tc><a:txBody><a:p><a:r><a:t>Symbol</a:t></a:r></a:p></a:txBody></a:tc>
            <a:tc><a:txBody><a:p><a:r><a:t>Meaning</a:t></a:r></a:p></a:txBody></a:tc>
          </a:tr>
          <a:tr>
            <a:tc><a:txBody><a:p><a:r><a:t>b</a:t></a:r></a:p></a:txBody></a:tc>
            <a:tc><a:txBody><a:p><a:r><a:t>Slope coefficient</a:t></a:r></a:p></a:txBody></a:tc>
          </a:tr>
        </a:tbl>
      </p:spTree></p:cSld>
    </p:sld>`
  );
  zip.file(
    "ppt/slides/_rels/slide1.xml.rels",
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
      <Relationship Id="rIdN1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide1.xml"/>
    </Relationships>`
  );
  zip.file(
    "ppt/notesSlides/notesSlide1.xml",
    `<p:notes xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
      <p:cSld><p:spTree>
        <p:sp><p:txBody><a:p><a:r><a:t>Emphasize interpreting slope units for the midterm.</a:t></a:r></a:p></p:txBody></p:sp>
      </p:spTree></p:cSld>
    </p:notes>`
  );

  // Slide 2: Image/Visual only (MUST NOT be dropped!)
  zip.file(
    "ppt/slides/slide2.xml",
    `<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree/></p:cSld></p:sld>`
  );

  // Slide 3: Normal text
  zip.file(
    "ppt/slides/slide3.xml",
    `<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
      <p:cSld><p:spTree>
        <p:sp><p:nvSpPr><p:nvPr><p:ph type="ctrTitle"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>Coefficient of Determination</a:t></a:r></a:p></p:txBody></p:sp>
        <p:sp><p:txBody><a:p><a:r><a:t>R squared measures variance explained.</a:t></a:r></a:p></p:txBody></p:sp>
      </p:spTree></p:cSld>
    </p:sld>`
  );

  return zip.generateAsync({ type: "nodebuffer" });
}

describe("PPTX Parser (Titles, Bullets, Tables, Speaker Notes, Zero Dropped Slides)", () => {
  it("extracts every slide in order including tables, speaker notes, and blank visual slides", async () => {
    const buf = await buildTestPptx();
    const pages = await parsePptxData(buf);

    expect(pages.length).toBe(3);
    expect(pages.map((p) => p.pageNumber)).toEqual([1, 2, 3]);

    // Slide 1: title, bullets, table, speaker notes
    expect(pages[0].content).toContain("Regression Overview");
    expect(pages[0].content).toContain("Simple linear model y = a + bx");
    expect(pages[0].content).toContain("Symbol | Meaning");
    expect(pages[0].content).toContain("b | Slope coefficient");
    expect(pages[0].content).toContain("Speaker Notes: Emphasize interpreting slope units");

    // Slide 2: preserved placeholder instead of dropped
    expect(pages[1].content).toContain("Visual / Diagram Slide 2");

    // Slide 3
    expect(pages[2].content).toContain("Coefficient of Determination");
    expect(pages[2].content).toContain("R squared measures variance explained.");
  });
});
