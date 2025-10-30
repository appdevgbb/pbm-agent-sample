import { stringify } from 'csv-stringify';
import { writeFile } from 'fs/promises';
import { PBMRecord } from './csv-processor.js';
import { AnalysisResult } from './analyzer.js';

export type AnalyzedRecord = PBMRecord & AnalysisResult & {
  processed_at: string;
};

export class OutputFormatter {
  /**
   * Output analysis results in the specified format
   */
  async output(results: AnalyzedRecord[], format: string, outputPath?: string): Promise<void> {
    switch (format.toLowerCase()) {
      case 'console':
        this.outputToConsole(results);
        break;
      case 'csv':
        await this.outputToCSV(results, outputPath);
        break;
      case 'json':
        await this.outputToJSON(results, outputPath);
        break;
      default:
        throw new Error(`Unsupported output format: ${format}. Supported formats: console, csv, json`);
    }
  }

  /**
   * Output results to console in a formatted table
   */
  private outputToConsole(results: AnalyzedRecord[]): void {
    console.log('\n📋 Analysis Results:');
    console.log('='.repeat(100));

    results.forEach((result, index) => {
      console.log(`\n${index + 1}. Record Analysis:`);
      console.log(`   Patient ID: ${result.patient_id || 'N/A'}`);
      console.log(`   Medication: ${result.medication_name || 'N/A'}`);
      console.log(`   Status: ${this.getStatusEmoji(result.status)} ${result.status}`);
      console.log(`   Confidence: ${(result.confidence * 100).toFixed(1)}%`);
      console.log(`   Reason: ${result.reason}`);
      
      if (result.recommendations && result.recommendations.length > 0) {
        console.log(`   Recommendations:`);
        result.recommendations.forEach(rec => console.log(`     • ${rec}`));
      }
      
      if (result.risk_factors && result.risk_factors.length > 0) {
        console.log(`   Risk Factors:`);
        result.risk_factors.forEach(risk => console.log(`     ⚠️  ${risk}`));
      }
      
      console.log(`   Processed: ${new Date(result.processed_at).toLocaleString()}`);
      console.log('-'.repeat(80));
    });
  }

  /**
   * Output results to CSV file
   */
  private async outputToCSV(results: AnalyzedRecord[], outputPath?: string): Promise<void> {
    const csvPath = outputPath || `pbm-analysis-${new Date().toISOString().split('T')[0]}.csv`;

    // Flatten the results for CSV output
    const flattenedResults = results.map(result => {
      const flattened: any = { ...result };
      
      // Convert arrays to strings for CSV compatibility
      if (result.recommendations) {
        flattened.recommendations = result.recommendations.join('; ');
      }
      
      if (result.risk_factors) {
        flattened.risk_factors = result.risk_factors.join('; ');
      }
      
      return flattened;
    });

    try {
      const csvContent = await new Promise<string>((resolve, reject) => {
        stringify(flattenedResults, {
          header: true,
          columns: this.getCSVColumns(results[0])
        }, (err, output) => {
          if (err) reject(err);
          else resolve(output);
        });
      });

      await writeFile(csvPath, csvContent, 'utf-8');
      console.log(`✅ Results saved to: ${csvPath}`);
    } catch (error) {
      throw new Error(`Failed to write CSV file: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  /**
   * Output results to JSON file
   */
  private async outputToJSON(results: AnalyzedRecord[], outputPath?: string): Promise<void> {
    const jsonPath = outputPath || `pbm-analysis-${new Date().toISOString().split('T')[0]}.json`;

    const output = {
      metadata: {
        generated_at: new Date().toISOString(),
        total_records: results.length,
        analysis_summary: this.generateSummary(results)
      },
      results: results
    };

    try {
      await writeFile(jsonPath, JSON.stringify(output, null, 2), 'utf-8');
      console.log(`✅ Results saved to: ${jsonPath}`);
    } catch (error) {
      throw new Error(`Failed to write JSON file: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  /**
   * Get appropriate emoji for status
   */
  private getStatusEmoji(status: string): string {
    const emojiMap: Record<string, string> = {
      'APPROVED': '✅',
      'DENIED': '❌',
      'PENDING': '⏳',
      'REQUIRES_REVIEW': '🔍',
      'ERROR': '⚠️'
    };
    return emojiMap[status] || '❓';
  }

  /**
   * Define CSV column order
   */
  private getCSVColumns(sampleRecord: AnalyzedRecord): string[] {
    const originalFields = Object.keys(sampleRecord).filter(key => 
      !['status', 'confidence', 'reason', 'recommendations', 'risk_factors', 'processed_at'].includes(key)
    );

    return [
      ...originalFields,
      'status',
      'confidence',
      'reason',
      'recommendations',
      'risk_factors',
      'processed_at'
    ];
  }

  /**
   * Generate analysis summary statistics
   */
  private generateSummary(results: AnalyzedRecord[]): any {
    const statusCounts = results.reduce((acc, result) => {
      acc[result.status] = (acc[result.status] || 0) + 1;
      return acc;
    }, {} as Record<string, number>);

    const confidenceStats = results.map(r => r.confidence);
    const avgConfidence = confidenceStats.reduce((a, b) => a + b, 0) / confidenceStats.length;

    const highRiskRecords = results.filter(r => 
      r.risk_factors && r.risk_factors.length > 0
    ).length;

    return {
      status_breakdown: statusCounts,
      average_confidence: Math.round(avgConfidence * 100) / 100,
      high_risk_records: highRiskRecords,
      total_with_recommendations: results.filter(r => 
        r.recommendations && r.recommendations.length > 0
      ).length
    };
  }

  /**
   * Create a detailed report in markdown format
   */
  async outputDetailedReport(results: AnalyzedRecord[], outputPath?: string): Promise<void> {
    const reportPath = outputPath || `pbm-analysis-report-${new Date().toISOString().split('T')[0]}.md`;
    
    const summary = this.generateSummary(results);
    
    let report = `# PBM Records Analysis Report\n\n`;
    report += `**Generated:** ${new Date().toLocaleString()}\n`;
    report += `**Total Records Analyzed:** ${results.length}\n\n`;
    
    report += `## Executive Summary\n\n`;
    report += `- **Average Confidence:** ${(summary.average_confidence * 100).toFixed(1)}%\n`;
    report += `- **High-Risk Records:** ${summary.high_risk_records}\n`;
    report += `- **Records with Recommendations:** ${summary.total_with_recommendations}\n\n`;
    
    report += `## Status Breakdown\n\n`;
    Object.entries(summary.status_breakdown).forEach(([status, count]) => {
      const percentage = ((count as number) / results.length * 100).toFixed(1);
      report += `- **${status}:** ${count} records (${percentage}%)\n`;
    });
    
    report += `\n## Detailed Analysis\n\n`;
    
    results.forEach((result, index) => {
      report += `### Record ${index + 1}\n`;
      report += `**Patient ID:** ${result.patient_id || 'N/A'}\n`;
      report += `**Medication:** ${result.medication_name || 'N/A'}\n`;
      report += `**Status:** ${result.status}\n`;
      report += `**Confidence:** ${(result.confidence * 100).toFixed(1)}%\n`;
      report += `**Analysis:** ${result.reason}\n`;
      
      if (result.recommendations && result.recommendations.length > 0) {
        report += `**Recommendations:**\n`;
        result.recommendations.forEach(rec => report += `- ${rec}\n`);
      }
      
      if (result.risk_factors && result.risk_factors.length > 0) {
        report += `**Risk Factors:**\n`;
        result.risk_factors.forEach(risk => report += `- ${risk}\n`);
      }
      
      report += `\n---\n\n`;
    });

    await writeFile(reportPath, report, 'utf-8');
    console.log(`📊 Detailed report saved to: ${reportPath}`);
  }
}