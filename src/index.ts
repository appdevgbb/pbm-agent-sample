#!/usr/bin/env node

import { Command } from 'commander';
import dotenv from 'dotenv';
import { PBMStatusAnalyzer } from './analyzer.js';
import { CSVProcessor } from './csv-processor.js';
import { OutputFormatter } from './output-formatter.js';

// Load environment variables
dotenv.config();

const program = new Command();

program
  .name('pbm-status')
  .description('Analyze Pharmacy Benefit Management (PBM) records using Azure OpenAI')
  .version('1.0.0');

program
  .command('analyze')
  .description('Analyze PBM records from a CSV file')
  .requiredOption('-f, --file <path>', 'Path to the CSV file containing PBM records')
  .option('-o, --output <path>', 'Output file path (optional)')
  .option('--format <format>', 'Output format: console, csv, json', 'console')
  .option('--batch-size <size>', 'Number of records to process in each batch', '10')
  .option('--delay <ms>', 'Delay between API calls in milliseconds', '50')
  .action(async (options) => {
    try {
      // Validate environment variables
      const requiredEnvVars = [
        'AZURE_OPENAI_API_KEY',
        'AZURE_OPENAI_ENDPOINT',
        'AZURE_OPENAI_DEPLOYMENT_NAME'
      ];

      const missingVars = requiredEnvVars.filter(varName => !process.env[varName]);
      if (missingVars.length > 0) {
        console.error('Missing required environment variables:', missingVars.join(', '));
        console.error('Please set these in your .env file or environment');
        process.exit(1);
      }

      console.log('🔍 Starting PBM record analysis...');
      console.log(`📁 Input file: ${options.file}`);
      console.log(`📊 Output format: ${options.format}`);

      // Initialize components
      const csvProcessor = new CSVProcessor();
      const analyzer = new PBMStatusAnalyzer({
        apiKey: process.env.AZURE_OPENAI_API_KEY!,
        endpoint: process.env.AZURE_OPENAI_ENDPOINT!,
        deploymentName: process.env.AZURE_OPENAI_DEPLOYMENT_NAME!
      });
      const outputFormatter = new OutputFormatter();

      // Read CSV file
      console.log('📖 Reading CSV file...');
      const records = await csvProcessor.readCSV(options.file);
      console.log(`✅ Found ${records.length} records to analyze`);

      // Process records in batches
      const batchSize = parseInt(options.batchSize);
      const delay = parseInt(options.delay);
      const results = [];

      for (let i = 0; i < records.length; i += batchSize) {
        const batch = records.slice(i, i + batchSize);
        console.log(`🔄 Processing batch ${Math.floor(i / batchSize) + 1} of ${Math.ceil(records.length / batchSize)} (${batch.length} records)`);

        const batchResults = await Promise.all(
          batch.map(async (record: any, index: number) => {
            try {
              const analysis = await analyzer.analyzeRecord(record);
              console.log(`✅ Analyzed record ${i + index + 1}: ${analysis.status}`);
              return {
                ...record,
                ...analysis,
                processed_at: new Date().toISOString()
              };
            } catch (error) {
              console.error(`❌ Failed to analyze record ${i + index + 1}:`, error instanceof Error ? error.message : 'Unknown error');
              return {
                ...record,
                status: 'ERROR',
                confidence: 0,
                reason: `Processing failed: ${error instanceof Error ? error.message : 'Unknown error'}`,
                processed_at: new Date().toISOString()
              };
            }
          })
        );

        results.push(...batchResults);

        // Add delay between batches to respect rate limits
        if (i + batchSize < records.length) {
          console.log(`⏳ Waiting ${delay}ms before next batch...`);
          await new Promise(resolve => setTimeout(resolve, delay));
        }
      }

      // Output results
      console.log('📝 Formatting results...');
      await outputFormatter.output(results, options.format, options.output);

      console.log(`🎉 Analysis complete! Processed ${results.length} records.`);
      
      // Summary statistics
      const statusCounts = results.reduce((acc, result) => {
        acc[result.status] = (acc[result.status] || 0) + 1;
        return acc;
      }, {} as Record<string, number>);

      console.log('\n📊 Summary:');
      Object.entries(statusCounts).forEach(([status, count]) => {
        console.log(`  ${status}: ${count} records`);
      });

    } catch (error) {
      console.error('❌ Error during analysis:', error instanceof Error ? error.message : 'Unknown error');
      process.exit(1);
    }
  });

program
  .command('setup')
  .description('Generate a sample .env file and CSV template')
  .action(async () => {
    console.log('🛠️  Setting up PBM Status CLI...');
    
    // Create sample .env file
    const envContent = `# Azure OpenAI Configuration
AZURE_OPENAI_API_KEY=your_api_key_here
AZURE_OPENAI_ENDPOINT=https://your-resource-name.openai.azure.com
AZURE_OPENAI_DEPLOYMENT_NAME=your_deployment_name_here

# Optional: Model configuration
AZURE_OPENAI_API_VERSION=2024-02-01
`;

    await import('fs/promises').then(fs => fs.writeFile('.env.example', envContent));
    console.log('✅ Created .env.example file');
    
    console.log('\n🔧 Next steps:');
    console.log('1. Copy .env.example to .env');
    console.log('2. Fill in your Azure OpenAI credentials');
    console.log('3. Run "pbm-status analyze --help" to see analysis options');
    console.log('4. Use "pbm-status analyze -f your-data.csv" to analyze your data');
  });

// Parse command line arguments
program.parse();