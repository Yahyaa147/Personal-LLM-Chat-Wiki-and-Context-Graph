export type ChatSource = "Claude" | "ChatGPT" | "Gemini";

export type MessageRole = "user" | "assistant" | "system" | "tool" | "unknown";

export type NormalizedMessage = {
  role: MessageRole;
  content: string;
  createdAt?: string;
  orderIndex: number;
};

export type NormalizedConversation = {
  source: ChatSource;
  externalId?: string;
  title: string;
  createdAt?: string;
  updatedAt?: string;
  rawJson?: unknown;
  messages: NormalizedMessage[];
};

export type ParsedConversation = NormalizedConversation;

export type ClaudeParseResult = {
  conversations: ParsedConversation[];
  topLevelKeys: string[];
  detectedMessageFields: string[];
  warnings: string[];
  skippedConversationCount: number;
  skippedConversationReasons: string[];
  parserVersion: string;
};

export type ImportPreview = {
  topLevelKeys: string[];
  detectedConversationCount: number;
  firstConversation?: {
    title: string;
    externalId?: string;
    messageCount: number;
    preview: string;
  };
  detectedMessageFields: string[];
  warnings: string[];
};

export type PickedImportFile = {
  filename: string;
  path?: string;
  text: string;
};

export type PreparedImport = {
  source: ChatSource;
  fileName: string;
  rawFilePath?: string;
  rawContent: string;
  fileHash: string;
  parserVersion: string;
  conversations: NormalizedConversation[];
  skippedConversationCount: number;
  skippedConversationReasons: string[];
  preview: ImportPreview;
};

export type ConversationSummary = {
  id: string;
  sourceType: string;
  filename: string;
  title: string;
  createdAt?: string;
  updatedAt?: string;
  messageCount: number;
  isFavorite: boolean;
  preview: string;
};

export type ImportSummary = {
  id: string;
  source: ChatSource;
  filename: string;
  importedAt: string;
  conversationCount: number;
  messageCount: number;
  chunkCount: number;
};

export type ArchiveStats = {
  overview: {
    importCount: number;
    conversationCount: number;
    messageCount: number;
    chunkCount: number;
    favoriteConversationCount: number;
  };
  sourceBreakdown: {
    source: string;
    conversationCount: number;
  }[];
  messagesByRole: {
    role: "user" | "assistant" | "other";
    messageCount: number;
  }[];
  topConversations: {
    id: string;
    title: string;
    sourceType: string;
    messageCount: number;
  }[];
  recentImports: ImportSummary[];
  dataQuality: {
    emptyConversationCount: number;
    emptyImportCount: number;
    zeroMessageImportCount: number;
    noPreviewConversationCount: number;
    untitledConversationCount: number;
    invalidImportRecordCount: number;
  };
};

export type MlTopicPrediction = {
  conversationId: string;
  title: string;
  predictedLabel: string;
  confidence: number;
  modelName: string;
  predictedAt: string;
};

export type MlTopicSnapshot = {
  predictions: MlTopicPrediction[];
  labelCounts: {
    label: string;
    count: number;
    averageConfidence: number;
  }[];
  predictedConversationCount: number;
  totalConversationCount: number;
  modelName?: string;
  lastPredictedAt?: string;
};

export type StoredMessage = {
  id: string;
  conversationId: string;
  role: MessageRole;
  content: string;
  createdAt?: string;
  orderIndex: number;
};

export type ConversationDetail = ConversationSummary & {
  externalId?: string;
  importedAt: string;
  messages: StoredMessage[];
};

export type SearchResult = {
  conversationId: string;
  conversationTitle: string;
  messageId: string;
  role: MessageRole;
  matchedField: "title" | "content";
  date?: string;
  snippet: string;
};

export type RagAnswerModel = "gemini-3.1-flash-lite" | "gemini-2.5-flash";
export type RagRerankMode = "local" | "gemini";

export type ChunkEmbeddingRecord = {
  chunkId: string;
  provider: "Gemini" | "Mock";
  model: string;
  dimensions: number;
  vector: number[];
  contentHash: string;
  embeddedAt: string;
};

export type RagIndexStatus = {
  provider: "Gemini" | "Mock";
  embeddingModel: string;
  answerModel: RagAnswerModel;
  hasApiKey: boolean;
  totalChunks: number;
  embeddedChunks: number;
  missingChunks: number;
  staleChunks: number;
  ready: boolean;
  lastEmbeddedAt?: string;
};

export type RagIndexProgress = {
  embeddedChunks: number;
  totalChunks: number;
  currentBatch: number;
  totalBatches: number;
};

export type RagIndexReceipt = {
  totalChunks: number;
  embeddedChunks: number;
  missingChunks: number;
  staleChunks: number;
  startedAt: string;
  completedAt: string;
};

export type RagSource = {
  id: string;
  sourceNumber: number;
  chunkId: string;
  conversationId: string;
  conversationTitle: string;
  messageId?: string;
  role: MessageRole;
  date?: string;
  snippet: string;
  text: string;
  score: number;
  vectorScore: number;
  keywordScore: number;
  rerankScore: number;
  exactMatch: boolean;
  titleMatch: boolean;
  rerankReason?: string;
};

export type SemanticSearchResult = RagSource;

export type CitationClaimRow = {
  id: string;
  claimText: string;
  status: "cited" | "uncited" | "invalid";
  citedSourceNumbers: number[];
  validSourceNumbers: number[];
  invalidCitations: string[];
  sourceSnippets: {
    sourceNumber: number;
    conversationTitle: string;
    snippet: string;
    overlapScore: number;
  }[];
};

export type CitationQuality = {
  status: "pass" | "warning" | "fail";
  citedSourceNumbers: number[];
  invalidCitations: string[];
  uncitedSourceNumbers: number[];
  uncitedClaimCount: number;
  checkedSentenceCount: number;
  claimRows: CitationClaimRow[];
};

export type RagAnswerDiagnostics = {
  chunksSearched: number;
  candidateCount: number;
  rejectedCandidateCount: number;
  sourcesReturned: number;
  hasEnoughEvidence: boolean;
  evidenceStatus: "supported" | "weak" | "missing";
  evidenceReason?: string;
  rerankModeUsed: RagRerankMode;
  rerankFallbackReason?: string;
  topScore?: number;
  topScores: {
    sourceNumber: number;
    score: number;
    vectorScore: number;
    keywordScore: number;
    rerankScore: number;
    exactMatch: boolean;
    titleMatch: boolean;
    conversationTitle: string;
    chunkId: string;
    rerankReason?: string;
  }[];
  usageType: "provider" | "estimated" | "unavailable";
  citationQuality: CitationQuality;
};

export type RagAnswerStatus = "answered" | "insufficient_context" | "not_ready" | "error";

export type RagAskHistoryTurn = {
  question: string;
  answer: string;
  status: RagAnswerStatus;
  generatedAt?: string;
  sources?: {
    conversationTitle: string;
    snippet: string;
    score?: number;
  }[];
};

export type RagAnswer = {
  question: string;
  answer: string;
  sources: RagSource[];
  status: RagAnswerStatus;
  provider: "Gemini" | "Mock";
  model: RagAnswerModel;
  generatedAt: string;
  usage?: {
    inputTokens?: number;
    outputTokens?: number;
    totalTokens?: number;
  };
  diagnostics: RagAnswerDiagnostics;
};

export type ConversationGraphOptions = {
  similarityThreshold?: number;
  maxEdgesPerNode?: number;
  maxConversations?: number;
  importId?: string;
  favoritesOnly?: boolean;
  query?: string;
  includeAiLabels?: boolean;
};

export type ConversationGraphResolvedOptions = Required<
  Pick<ConversationGraphOptions, "similarityThreshold" | "maxEdgesPerNode" | "maxConversations" | "favoritesOnly" | "query" | "includeAiLabels">
> & {
  importId?: string;
};

export type ConversationGraphNode = {
  id: string;
  title: string;
  sourceType: string;
  filename: string;
  createdAt?: string;
  updatedAt?: string;
  messageCount: number;
  chunkCount: number;
  degree: number;
  communityId: string;
  isFavorite: boolean;
  preview: string;
  x: number;
  y: number;
  size: number;
  color: string;
};

export type ConversationGraphEdge = {
  id: string;
  source: string;
  target: string;
  similarity: number;
  weight: number;
  width: number;
  color: string;
  sourceSnippet?: string;
  targetSnippet?: string;
  sourceChunkId?: string;
  targetChunkId?: string;
  sourceMessageId?: string;
  targetMessageId?: string;
};

export type ConversationGraphNeighbor = {
  nodeId: string;
  neighborId: string;
  rank: number;
  similarity: number;
  status: "visible" | "filtered";
  edgeId?: string;
};

export type ConversationGraphLabel = {
  fingerprint: string;
  provider: ChunkEmbeddingRecord["provider"];
  model: RagAnswerModel;
  communityId: string;
  label: string;
  summary: string;
  generatedAt: string;
};

export type ConversationGraphCommunity = {
  id: string;
  nodeIds: string[];
  label?: ConversationGraphLabel;
  color: string;
};

export type ConversationGraphLabelStatus =
  | "disabled"
  | "unavailable"
  | "cached"
  | "generated"
  | "partial"
  | "error";

export type ConversationGraphSnapshot = {
  status: "empty" | "needs_index" | "partial_index" | "ready";
  generatedAt: string;
  provider: ChunkEmbeddingRecord["provider"];
  embeddingModel: string;
  answerModel: RagAnswerModel;
  fingerprint: string;
  options: ConversationGraphResolvedOptions;
  nodes: ConversationGraphNode[];
  edges: ConversationGraphEdge[];
  neighbors: ConversationGraphNeighbor[];
  communities: ConversationGraphCommunity[];
  labelStatus: ConversationGraphLabelStatus;
  labelError?: string;
  stats: {
    totalConversations: number;
    candidateConversations: number;
    embeddedConversations: number;
    cappedConversations: number;
    embeddedChunks: number;
    indexTotalChunks: number;
    indexEmbeddedChunks: number;
    indexMissingChunks: number;
    indexStaleChunks: number;
    edgeCount: number;
    communityCount: number;
  };
};

export type ImportReceipt = {
  sourceId: string;
  conversationCount: number;
  messageCount: number;
  chunkCount: number;
  skippedConversationCount: number;
  skippedMessageCount: number;
  skippedConversationReasons?: string[];
  duplicateSourceId?: string;
  replacedIncompleteDuplicate?: boolean;
};
