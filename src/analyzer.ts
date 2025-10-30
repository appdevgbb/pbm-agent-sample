import OpenAI from 'openai';
import { PBMRecord } from './csv-processor.js';

export interface AnalysisResult {
  status: 'APPROVED' | 'DENIED' | 'PENDING' | 'REQUIRES_REVIEW' | 'ERROR';
  confidence: number; // 0-1 confidence score
  reason: string;
  recommendations?: string[];
  risk_factors?: string[];
}

export interface AzureOpenAIConfig {
  apiKey: string;
  endpoint: string;
  deploymentName: string;
  apiVersion?: string;
}

export class PBMStatusAnalyzer {
  private openai: OpenAI;
  private deploymentName: string;

  constructor(config: AzureOpenAIConfig) {
    this.deploymentName = config.deploymentName;
    
    this.openai = new OpenAI({
      apiKey: config.apiKey,
      baseURL: `${config.endpoint}/openai/deployments/${config.deploymentName}`,
      defaultQuery: { 'api-version': config.apiVersion || '2024-02-01' },
      defaultHeaders: {
        'api-key': config.apiKey,
      },
    });
  }

  /**
   * Analyze a single PBM record to determine its status
   */
  async analyzeRecord(record: PBMRecord): Promise<AnalysisResult> {
    try {
      const prompt = this.buildAnalysisPrompt(record);
      
      const response = await this.openai.chat.completions.create({
        model: this.deploymentName,
        messages: [
          {
            role: 'system',
            content: this.getSystemPrompt()
          },
          {
            role: 'user',
            content: prompt
          }
        ],
        temperature: 0.1, // Low temperature for consistent analysis
        max_tokens: 1000,
        response_format: { type: 'json_object' }
      });

      const content = response.choices[0]?.message?.content;
      if (!content) {
        throw new Error('No response content received from Azure OpenAI');
      }

      try {
        const analysis = JSON.parse(content) as AnalysisResult;
        return this.validateAndNormalizeAnalysis(analysis);
      } catch (parseError) {
        throw new Error(`Failed to parse analysis response: ${parseError}`);
      }

    } catch (error) {
      console.error('Error during OpenAI analysis:', error);
      return {
        status: 'ERROR',
        confidence: 0,
        reason: `Analysis failed: ${error instanceof Error ? error.message : 'Unknown error'}`
      };
    }
  }

  /**
   * Build the analysis prompt from a PBM record
   */
  private buildAnalysisPrompt(record: PBMRecord): string {
    const recordInfo = Object.entries(record)
      .filter(([_, value]) => value !== undefined && value !== null && value !== '')
      .map(([key, value]) => `${key}: ${value}`)
      .join('\n');

    return `Please analyze this Pharmacy Benefit Management (PBM) record and determine its status:

${recordInfo}

Based on this information, please provide a comprehensive analysis focusing on:
1. Current claim status and processing state
2. Prior authorization requirements and status
3. Formulary compliance and tier placement
4. Potential issues or red flags
5. Recommendations for resolution if needed

Consider factors such as:
- Claim processing status and any rejection reasons
- Prior authorization status and requirements
- Formulary tier and coverage levels
- Prescription details (NDC, quantity, days supply)
- Provider and pharmacy information
- Patient insurance and plan details
- Any unusual patterns or discrepancies`;
  }

  /**
   * Get the system prompt for the AI model
   */
  private getSystemPrompt(): string {
    return `You are an expert Pharmacy Benefit Management (PBM) analyst specializing in prescription claim analysis and status determination. 

Your role is to analyze PBM records and provide accurate status assessments with high confidence levels.

For each record, you must respond with a JSON object containing:
{
  "status": "APPROVED" | "DENIED" | "PENDING" | "REQUIRES_REVIEW" | "ERROR",
  "confidence": 0.0-1.0,
  "reason": "Detailed explanation of the status determination",
  "recommendations": ["List of actionable recommendations if applicable"],
  "risk_factors": ["List of identified risk factors or concerns"]
}

Status Guidelines:
- APPROVED: Claim is processed and approved, no issues detected
- DENIED: Claim is definitively denied with clear reasons
- PENDING: Claim is in process, awaiting information or approval
- REQUIRES_REVIEW: Potential issues detected that need human review
- ERROR: Insufficient data or analysis not possible

Confidence Scoring:
- 0.9-1.0: Very high confidence based on clear indicators
- 0.7-0.8: High confidence with strong supporting evidence
- 0.5-0.6: Moderate confidence with some uncertainty
- 0.3-0.4: Low confidence, requires additional review
- 0.0-0.2: Very low confidence or insufficient data

Always provide specific, actionable insights based on industry standards and best practices for PBM operations.`;
  }

  /**
   * Validate and normalize the analysis result
   */
  private validateAndNormalizeAnalysis(analysis: any): AnalysisResult {
    const validStatuses = ['APPROVED', 'DENIED', 'PENDING', 'REQUIRES_REVIEW', 'ERROR'];
    
    // Ensure required fields exist
    if (!analysis.status || !validStatuses.includes(analysis.status)) {
      analysis.status = 'ERROR';
    }

    if (typeof analysis.confidence !== 'number' || analysis.confidence < 0 || analysis.confidence > 1) {
      analysis.confidence = 0.5;
    }

    if (!analysis.reason || typeof analysis.reason !== 'string') {
      analysis.reason = 'Analysis completed but no specific reason provided';
    }

    // Ensure arrays are properly formatted
    if (analysis.recommendations && !Array.isArray(analysis.recommendations)) {
      analysis.recommendations = [];
    }

    if (analysis.risk_factors && !Array.isArray(analysis.risk_factors)) {
      analysis.risk_factors = [];
    }

    return {
      status: analysis.status,
      confidence: Math.round(analysis.confidence * 100) / 100, // Round to 2 decimal places
      reason: analysis.reason,
      recommendations: analysis.recommendations || [],
      risk_factors: analysis.risk_factors || []
    };
  }

  /**
   * Analyze multiple records in batch (for efficiency)
   */
  async analyzeBatch(records: PBMRecord[]): Promise<AnalysisResult[]> {
    const results = await Promise.all(
      records.map(record => this.analyzeRecord(record))
    );
    return results;
  }

  /**
   * Test the connection to Azure OpenAI
   */
  async testConnection(): Promise<boolean> {
    try {
      const response = await this.openai.chat.completions.create({
        model: this.deploymentName,
        messages: [
          {
            role: 'user',
            content: 'Hello, please respond with "Connection successful" if you can read this message.'
          }
        ],
        max_tokens: 10,
        temperature: 0
      });

      return response.choices[0]?.message?.content?.includes('Connection successful') || false;
    } catch (error) {
      console.error('Connection test failed:', error);
      return false;
    }
  }
}