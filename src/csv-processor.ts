import { parse } from 'csv-parse/sync';
import { readFile } from 'fs/promises';

export interface PBMRecord {
  id?: string;
  patient_name?: string;
  patient_id?: string;
  medication_name?: string;
  ndc_number?: string;
  prescription_date?: string;
  prescriber_name?: string;
  prescriber_npi?: string;
  pharmacy_name?: string;
  pharmacy_ncpdp?: string;
  insurance_plan?: string;
  prior_authorization_status?: string;
  formulary_tier?: string;
  copay_amount?: string;
  claim_status?: string;
  rejection_reason?: string;
  days_supply?: string;
  quantity_dispensed?: string;
  refills_remaining?: string;
  [key: string]: any; // Allow additional fields
}

export class CSVProcessor {
  /**
   * Read and parse a CSV file containing PBM records
   */
  async readCSV(filePath: string): Promise<PBMRecord[]> {
    try {
      const fileContent = await readFile(filePath, 'utf-8');
      
      const records = parse(fileContent, {
        columns: true, // Use first row as column names
        skip_empty_lines: true,
        trim: true,
        cast: true // Automatically cast values to appropriate types
      }) as PBMRecord[];

      // Validate that we have at least some data
      if (records.length === 0) {
        throw new Error('CSV file contains no data records');
      }

      return records;
    } catch (error) {
      if (error instanceof Error) {
        throw new Error(`Failed to read CSV file: ${error.message}`);
      }
      throw new Error('Failed to read CSV file: Unknown error');
    }
  }

  /**
   * Validate that a record has the minimum required fields for analysis
   */
  validateRecord(record: PBMRecord): { isValid: boolean; missingFields: string[] } {
    // Define minimum required fields for meaningful PBM analysis
    const requiredFields = [
      'patient_id',
      'medication_name',
      'claim_status'
    ];

    const missingFields = requiredFields.filter(field => 
      !record[field] || (typeof record[field] === 'string' && record[field].trim() === '')
    );

    return {
      isValid: missingFields.length === 0,
      missingFields
    };
  }

  /**
   * Get a summary of the CSV data structure
   */
  getDataSummary(records: PBMRecord[]): {
    totalRecords: number;
    columns: string[];
    sampleRecord: PBMRecord;
    validRecords: number;
    invalidRecords: number;
  } {
    if (records.length === 0) {
      return {
        totalRecords: 0,
        columns: [],
        sampleRecord: {},
        validRecords: 0,
        invalidRecords: 0
      };
    }

    const columns = Object.keys(records[0]);
    const validationResults = records.map(record => this.validateRecord(record));
    const validRecords = validationResults.filter(result => result.isValid).length;

    return {
      totalRecords: records.length,
      columns,
      sampleRecord: records[0],
      validRecords,
      invalidRecords: records.length - validRecords
    };
  }

  /**
   * Clean and normalize record data for analysis
   */
  cleanRecord(record: PBMRecord): PBMRecord {
    const cleaned: PBMRecord = {};

    // Clean and normalize each field
    Object.entries(record).forEach(([key, value]) => {
      if (value !== null && value !== undefined) {
        // Convert to string and trim whitespace
        const stringValue = String(value).trim();
        
        // Handle empty strings
        if (stringValue === '' || stringValue.toLowerCase() === 'null' || stringValue.toLowerCase() === 'n/a') {
          cleaned[key] = undefined;
        } else {
          // Normalize common field values
          if (key === 'claim_status') {
            cleaned[key] = this.normalizeClaimStatus(stringValue);
          } else if (key === 'prior_authorization_status') {
            cleaned[key] = this.normalizePriorAuthStatus(stringValue);
          } else {
            cleaned[key] = stringValue;
          }
        }
      }
    });

    return cleaned;
  }

  private normalizeClaimStatus(status: string): string {
    const normalized = status.toLowerCase().trim();
    
    // Map variations to standard statuses
    const statusMap: Record<string, string> = {
      'approved': 'APPROVED',
      'paid': 'APPROVED',
      'processed': 'APPROVED',
      'denied': 'DENIED',
      'rejected': 'DENIED',
      'declined': 'DENIED',
      'pending': 'PENDING',
      'in process': 'PENDING',
      'processing': 'PENDING',
      'review': 'PENDING',
      'cancelled': 'CANCELLED',
      'canceled': 'CANCELLED',
      'voided': 'CANCELLED'
    };

    return statusMap[normalized] || status.toUpperCase();
  }

  private normalizePriorAuthStatus(status: string): string {
    const normalized = status.toLowerCase().trim();
    
    const statusMap: Record<string, string> = {
      'approved': 'APPROVED',
      'authorized': 'APPROVED',
      'denied': 'DENIED',
      'rejected': 'DENIED',
      'pending': 'PENDING',
      'required': 'REQUIRED',
      'not required': 'NOT_REQUIRED',
      'not needed': 'NOT_REQUIRED',
      'n/a': 'NOT_REQUIRED'
    };

    return statusMap[normalized] || status.toUpperCase();
  }
}