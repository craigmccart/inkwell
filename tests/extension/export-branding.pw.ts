import { chromium, expect, test } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
import { buildPrintHtml } from '../../lib/export';
import { buildDocx } from '../../lib/export/docx';

for (const length of ['short','multipage','empty'] as const) test(`branded ${length} export embeds the logo and keeps every page footer clear of text`,async({},info)=>{
  const text=length==='empty'?'':length==='short'?'A little curiosity goes a long way.':Array.from({length:36},(_,i)=>`Paragraph ${i+1}. A good idea deserves room to grow. This is a writing sample for checking the exported page layout. The ink-pot signature should sit quietly below these words, with plenty of space between the writing and the footer.`).join('\n\n');
  const browser=await chromium.launch({headless:true,...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{channel:'chromium'})});
  try {
    const page=await browser.newPage();let externalRequests=0;page.on('request',r=>{if(/^https?:/.test(r.url()))externalRequests++;});
    await page.setContent(buildPrintHtml('A little room for your words',text));
    await expect(page.locator('.export-signature img')).toBeVisible();
    expect(await page.locator('.export-signature img').evaluate((el:HTMLImageElement)=>el.complete&&el.naturalWidth>0)).toBe(true);
    const pdf=await page.pdf({path:info.outputPath('inkwell.pdf'),preferCSSPageSize:true,printBackground:false,displayHeaderFooter:false});
    await writeFile(info.outputPath('inkwell.docx'),buildDocx(text,'A little room for your words'));
    const pdfjs=await import('pdfjs-dist/legacy/build/pdf.mjs');
    const task=pdfjs.getDocument({data:new Uint8Array(pdf),useSystemFonts:true});
    try {
      const document=await task.promise;
      if(length!=='multipage')expect(document.numPages).toBe(1);
      if(length==='multipage')expect(document.numPages).toBeGreaterThan(1);
      for(let index=1;index<=document.numPages;index++){
        const sheet=await document.getPage(index);const content=await sheet.getTextContent();
        const items=content.items.filter((item):item is import('pdfjs-dist/types/src/display/api').TextItem=>'str' in item && !!item.str.trim());
        const signature=items.filter(item=>item.str==='Made with Inkwell');expect(signature).toHaveLength(1);
        const y=signature[0]!.transform[5]!;
        expect(y).toBeGreaterThan(10);expect(y).toBeLessThan(45);
        for(const item of items.filter(item=>item!==signature[0]))expect(item.transform[5]).toBeGreaterThan(y+16);
        const operators=await sheet.getOperatorList();expect(operators.fnArray).toContain(pdfjs.OPS.paintImageXObject);
      }
      expect(externalRequests).toBe(0);
    } finally {await task.destroy();}
  } finally {await browser.close();}
});
