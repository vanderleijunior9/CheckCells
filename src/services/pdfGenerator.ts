import jsPDF from 'jspdf';
// @ts-ignore - jspdf-autotable doesn't have perfect TypeScript support
import autoTable from 'jspdf-autotable';

interface TestData {
  diagnosticianName: string;
  testId: string;
  dateOfTest: string;
  testType: string;
  status: string;
  volume?: number;
  days?: number;
  delution?: number;
  videoUrl?: string[];
}

interface PDFOptions {
  comments?: string;
}

/**
 * Generates a PDF document with test details
 * @param testData - The test data to include in the PDF
 * @param options - Additional options like comments
 * @returns The PDF document as a blob URL
 */
export const generateTestPDF = (
  testData: TestData,
  options: PDFOptions = {}
): void => {
  const doc = new jsPDF();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 20;
  let yPosition = margin;

  // Colors
  const primaryColor = [2, 123, 93]; // #027b5d
  const textColor = [12, 12, 13]; // #0c0c0d
  const grayColor = [53, 59, 64]; // #353b40

  // Header Section
  doc.setFillColor(...primaryColor);
  doc.rect(0, 0, pageWidth, 40, 'F');
  
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(24);
  doc.setFont('helvetica', 'bold');
  doc.text('Semen Test Results', margin, 25);

  yPosition = 50;

  // Test Information Section
  doc.setTextColor(...textColor);
  doc.setFontSize(16);
  doc.setFont('helvetica', 'bold');
  doc.text('Test Information', margin, yPosition);
  yPosition += 10;

  // Test Details Table
  const testDetails = [
    ['Laboratory Scientist', testData.diagnosticianName || 'N/A'],
    ['Test ID', testData.testId || 'N/A'],
    ['Date of Test', testData.dateOfTest || 'N/A'],
    ['Test Type', testData.testType || 'N/A'],
    ['Status', testData.status || 'N/A'],
    ['Volume', testData.volume !== undefined ? `${testData.volume} mL` : 'N/A'],
    ['Days Since Ejaculation', testData.days !== undefined ? `${testData.days} days` : 'N/A'],
    ['Dilution', testData.delution !== undefined ? String(testData.delution) : 'N/A'],
  ];

  autoTable(doc, {
    startY: yPosition,
    head: [['Parameter', 'Value']],
    body: testDetails,
    theme: 'striped',
    headStyles: {
      fillColor: primaryColor,
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    styles: {
      fontSize: 10,
      cellPadding: 5,
    },
    columnStyles: {
      0: { fontStyle: 'bold', cellWidth: 80 },
      1: { cellWidth: 'auto' },
    },
    margin: { left: margin, right: margin },
  });

  // Get the final Y position after the table
  const finalY = (doc as any).lastAutoTable?.finalY || yPosition + 50;
  yPosition = finalY + 15;

  // Video URLs Section (if available)
  if (testData.videoUrl && testData.videoUrl.length > 0) {
    // Check if we need a new page
    if (yPosition > pageHeight - 40) {
      doc.addPage();
      yPosition = margin;
    }

    doc.setFontSize(16);
    doc.setFont('helvetica', 'bold');
    doc.text('Test Videos', margin, yPosition);
    yPosition += 10;

    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...grayColor);
    doc.text(`Total Videos: ${testData.videoUrl.length}`, margin, yPosition);
    yPosition += 8;

    testData.videoUrl.forEach((url, index) => {
      // Check if we need a new page
      if (yPosition > pageHeight - 30) {
        doc.addPage();
        yPosition = margin;
      }

      doc.setFontSize(10);
      doc.setTextColor(2, 123, 93); // Link color
      doc.text(`Video ${index + 1}: ${url}`, margin, yPosition, {
        maxWidth: pageWidth - 2 * margin,
      });
      yPosition += 7;
    });

    yPosition += 5;
  }

  // Comments Section
  if (options.comments) {
    // Check if we need a new page
    if (yPosition > pageHeight - 50) {
      doc.addPage();
      yPosition = margin;
    }

    doc.setFontSize(16);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...textColor);
    doc.text('Additional Comments', margin, yPosition);
    yPosition += 10;

    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...textColor);
    
    // Split long comments into multiple lines
    const splitComments = doc.splitTextToSize(
      options.comments,
      pageWidth - 2 * margin
    );
    
    splitComments.forEach((line: string) => {
      // Check if we need a new page
      if (yPosition > pageHeight - 20) {
        doc.addPage();
        yPosition = margin;
      }
      doc.text(line, margin, yPosition);
      yPosition += 6;
    });
  }

  // Footer
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(...grayColor);
    doc.text(
      `Generated on ${new Date().toLocaleString()}`,
      pageWidth - margin,
      pageHeight - 10,
      { align: 'right' }
    );
    doc.text(
      `Page ${i} of ${totalPages}`,
      margin,
      pageHeight - 10
    );
  }

  // Generate filename
  const filename = `${testData.testId || 'test'}_test_report.pdf`;
  
  // Save the PDF
  doc.save(filename);
};

/**
 * Generates a PDF document as a blob URL for preview
 * @param testData - The test data to include in the PDF
 * @param options - Additional options like comments
 * @returns The PDF document as a blob URL
 */
export const generateTestPDFPreview = (
  testData: TestData,
  options: PDFOptions = {}
): string => {
  const doc = new jsPDF();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 20;
  let yPosition = margin;

  // Colors
  const primaryColor = [2, 123, 93]; // #027b5d
  const textColor = [12, 12, 13]; // #0c0c0d
  const grayColor = [53, 59, 64]; // #353b40

  // Header Section
  doc.setFillColor(...primaryColor);
  doc.rect(0, 0, pageWidth, 40, 'F');
  
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(24);
  doc.setFont('helvetica', 'bold');
  doc.text('Semen Test Results', margin, 25);

  yPosition = 50;

  // Test Information Section
  doc.setTextColor(...textColor);
  doc.setFontSize(16);
  doc.setFont('helvetica', 'bold');
  doc.text('Test Information', margin, yPosition);
  yPosition += 10;

  // Test Details Table
  const testDetails = [
    ['Laboratory Scientist', testData.diagnosticianName || 'N/A'],
    ['Test ID', testData.testId || 'N/A'],
    ['Date of Test', testData.dateOfTest || 'N/A'],
    ['Test Type', testData.testType || 'N/A'],
    ['Status', testData.status || 'N/A'],
    ['Volume', testData.volume !== undefined ? `${testData.volume} mL` : 'N/A'],
    ['Days Since Ejaculation', testData.days !== undefined ? `${testData.days} days` : 'N/A'],
    ['Dilution', testData.delution !== undefined ? String(testData.delution) : 'N/A'],
  ];

  autoTable(doc, {
    startY: yPosition,
    head: [['Parameter', 'Value']],
    body: testDetails,
    theme: 'striped',
    headStyles: {
      fillColor: primaryColor,
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    styles: {
      fontSize: 10,
      cellPadding: 5,
    },
    columnStyles: {
      0: { fontStyle: 'bold', cellWidth: 80 },
      1: { cellWidth: 'auto' },
    },
    margin: { left: margin, right: margin },
  });

  // Get the final Y position after the table
  const finalY = (doc as any).lastAutoTable?.finalY || yPosition + 50;
  yPosition = finalY + 15;

  // Video URLs Section (if available)
  if (testData.videoUrl && testData.videoUrl.length > 0) {
    // Check if we need a new page
    if (yPosition > pageHeight - 40) {
      doc.addPage();
      yPosition = margin;
    }

    doc.setFontSize(16);
    doc.setFont('helvetica', 'bold');
    doc.text('Test Videos', margin, yPosition);
    yPosition += 10;

    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...grayColor);
    doc.text(`Total Videos: ${testData.videoUrl.length}`, margin, yPosition);
    yPosition += 8;

    testData.videoUrl.forEach((url, index) => {
      // Check if we need a new page
      if (yPosition > pageHeight - 30) {
        doc.addPage();
        yPosition = margin;
      }

      doc.setFontSize(10);
      doc.setTextColor(2, 123, 93); // Link color
      doc.text(`Video ${index + 1}: ${url}`, margin, yPosition, {
        maxWidth: pageWidth - 2 * margin,
      });
      yPosition += 7;
    });

    yPosition += 5;
  }

  // Comments Section
  if (options.comments) {
    // Check if we need a new page
    if (yPosition > pageHeight - 50) {
      doc.addPage();
      yPosition = margin;
    }

    doc.setFontSize(16);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...textColor);
    doc.text('Additional Comments', margin, yPosition);
    yPosition += 10;

    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...textColor);
    
    // Split long comments into multiple lines
    const splitComments = doc.splitTextToSize(
      options.comments,
      pageWidth - 2 * margin
    );
    
    splitComments.forEach((line: string) => {
      // Check if we need a new page
      if (yPosition > pageHeight - 20) {
        doc.addPage();
        yPosition = margin;
      }
      doc.text(line, margin, yPosition);
      yPosition += 6;
    });
  }

  // Footer
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(...grayColor);
    doc.text(
      `Generated on ${new Date().toLocaleString()}`,
      pageWidth - margin,
      pageHeight - 10,
      { align: 'right' }
    );
    doc.text(
      `Page ${i} of ${totalPages}`,
      margin,
      pageHeight - 10
    );
  }

  // Generate blob URL instead of downloading
  const pdfBlob = doc.output('blob');
  return URL.createObjectURL(pdfBlob);
};

