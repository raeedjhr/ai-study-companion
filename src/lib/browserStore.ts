import JSZip from "jszip";
import { calculateSM2, computeRetentionScore, isCardDue, type ReviewRating } from "./sm2";
import {
  allocateQuestionsByTopic,
  calculateTopicMastery,
  stepDifficulty,
  type Difficulty,
} from "./adaptive";
import {
  countWords,
  rankPagesByQuery,
  splitRawTextIntoPages,
  tokenize,
  type IndexedPage,
} from "./chunker";
import { formatCitation } from "./citations";
import type { CornellCue, CornellNoteSection } from "@/types/study";

const STORAGE_KEY = "studypilot-static-db-v1";

interface StoredDocument {
  id: string;
  title: string;
  fileName: string | null;
  sourceType: "pdf" | "pptx" | "text";
  pageCount: number;
  wordCount: number;
  createdAt: string;
  updatedAt: string;
}

interface StoredPage {
  id: string;
  documentId: string;
  pageNumber: number;
  content: string;
  wordCount: number;
}

interface StoredTopic {
  id: string;
  documentId: string;
  name: string;
  description: string;
  masteryScore: number;
  sourcePages: number[];
}

interface StoredCornell {
  id: string;
  documentId: string;
  cues: CornellCue[];
  notes: CornellNoteSection[];
  summary: string;
  updatedAt: string;
}

interface StoredFlashcard {
  id: string;
  documentId: string;
  topicId: string | null;
  front: string;
  back: string;
  pageNumber: number;
  repetitions: number;
  interval: number;
  easeFactor: number;
  nextReviewDate: string;
  lastReviewedAt: string | null;
  totalReviews: number;
  correctReviews: number;
}

interface StoredExamQuestion {
  id: string;
  examAttemptId: string;
  documentId: string;
  topicId: string | null;
  orderIndex: number;
  type: "mcq" | "short_answer";
  difficulty: Difficulty;
  prompt: string;
  options: string[] | null;
  correctAnswer: string;
  rubric: string | null;
  explanation: string;
  pageNumber: number;
  userAnswer: string | null;
  isFlagged: boolean;
  isCorrect: boolean | null;
  aiFeedback: string | null;
  score: number | null;
}

interface StoredExamAttempt {
  id: string;
  title: string;
  mode: "timed" | "adaptive";
  documentIds: string[];
  focusTopicId: string | null;
  questionCount: number;
  durationSeconds: number;
  remainingSeconds: number | null;
  status: "in_progress" | "completed";
  scorePercent: number | null;
  correctCount: number;
  currentDifficulty: Difficulty;
  startedAt: string;
  completedAt: string | null;
}

interface StoredChatMessage {
  id: string;
  documentId: string;
  role: "user" | "assistant";
  content: string;
  citedPages: number[];
  createdAt: string;
}

interface StaticDB {
  documents: StoredDocument[];
  pages: StoredPage[];
  topics: StoredTopic[];
  cornells: StoredCornell[];
  flashcards: StoredFlashcard[];
  exams: StoredExamAttempt[];
  examQuestions: StoredExamQuestion[];
  chats: StoredChatMessage[];
}

function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function createSeedDB(): StaticDB {
  const now = new Date();
  const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000).toISOString();
  const daysFromNow = (d: number) => new Date(now.getTime() + d * 86_400_000).toISOString();
  const docId = "seed-cs229-ml";

  const lecturePages: Array<{ pageNumber: number; content: string }> = [
    {
      pageNumber: 1,
      content: `Supervised vs Unsupervised Learning & Problem Formulation

Machine learning studies algorithms that improve performance P on a task T through experience E. In supervised learning, the training dataset consists of labeled pairs (x^(i), y^(i)) drawn from an unknown joint distribution. The goal is to learn a hypothesis function h(x) that generalizes to unseen test inputs.

Supervised problems divide into two main categories:
- Regression: predicting a continuous real-valued target y in R (for example, predicting house prices from square footage and location).
- Classification: predicting a discrete class label y in {0, 1, ..., K-1} (for example, spam detection or medical image diagnosis).

In unsupervised learning, data contains only input features x^(i) with no target labels. Algorithms discover hidden structure such as clusters (k-means), low-dimensional manifolds (PCA), or density estimates (Gaussian Mixture Models). Reinforcement learning differs from both by training an agent via sequential rewards and penalties in an environment.

Notation conventions: m denotes the number of training examples, n denotes the number of input features, X is the m x n design matrix, y is the target vector, and theta represents the learnable parameter vector.`,
    },
    {
      pageNumber: 2,
      content: `Linear Regression, MSE Cost Function & Normal Equations

Linear regression models a continuous response as a linear combination of input features plus an intercept term: h_theta(x) = theta_0 + theta_1 x_1 + ... + theta_n x_n = theta^T x (with x_0 = 1).

To measure how well the hypothesis fits the training data, we minimize the Mean Squared Error (MSE) cost function (scaled by 1/2 for cleaner derivatives):
J(theta) = (1 / (2m)) * sum_{i=1..m} (h_theta(x^(i)) - y^(i))^2.

Under the probabilistic assumption that target errors epsilon^(i) are independent and identically distributed Gaussian noise N(0, sigma^2), minimizing MSE is mathematically equivalent to Maximum Likelihood Estimation (MLE).

For moderate feature counts (roughly n < 10,000), theta can be solved analytically in closed form using the Normal Equations:
theta = (X^T X)^{-1} X^T y.

If X^T X is singular or non-invertible (due to redundant linearly dependent features or having more features than examples, n > m), we either remove redundant features, apply regularization, or use the Moore-Penrose pseudoinverse. Matrix inversion costs O(n^3), so iterative optimization is preferred for very large feature spaces.`,
    },
    {
      pageNumber: 3,
      content: `Gradient Descent, Learning Rates & Feature Scaling

Gradient descent is an iterative first-order optimization algorithm that updates parameters in the direction of steepest descent of the cost function:
theta_j := theta_j - alpha * (partial J(theta) / partial theta_j).

The learning rate alpha controls step size:
- If alpha is too small, convergence is extremely slow and requires many epochs.
- If alpha is too large, updates can overshoot the global minimum and even diverge toward infinity.

Variants differ by how much data is used per update:
- Batch Gradient Descent computes the exact gradient over all m training examples per step. It converges smoothly for convex objectives like MSE but is expensive on massive datasets.
- Stochastic Gradient Descent (SGD) updates parameters using a single randomly selected example per step. It is much faster per step but exhibits noisy oscillations around the minimum.
- Mini-Batch Gradient Descent balances both by averaging gradients over small batches (e.g., 32, 64, or 256 examples), exploiting vectorized GPU hardware.

Feature scaling (standardization: z = (x - mu) / sigma, or min-max scaling to [0, 1]) is critical for gradient descent. When features differ by orders of magnitude, cost contours become elongated ellipses, forcing zig-zagging trajectories and dramatically slower convergence.`,
    },
    {
      pageNumber: 4,
      content: `Bias-Variance Tradeoff, Overfitting & Underfitting

The expected generalization error on unseen test data decomposes into three fundamental components:
E[(y - h_hat(x))^2] = Bias^2 + Variance + Irreducible Error (sigma^2).

- Bias measures the error caused by overly rigid modeling assumptions (underfitting). A linear model fit to strongly nonlinear quadratic data has high bias: both training error and validation error remain high.
- Variance measures how sensitive a trained model is to fluctuations in the training sample (overfitting). A high-degree polynomial that memorizes noise achieves near-zero training error but suffers huge validation error.
- Irreducible error represents intrinsic label noise that no model can eliminate.

Diagnostics via learning curves:
- High Bias (Underfitting): training error and validation error converge closely at an unacceptably high level. Adding more training data rarely helps; instead add richer features, higher model capacity, or reduce regularization.
- High Variance (Overfitting): training error is very low while validation error stays much higher, leaving a wide generalization gap. Collecting more training data, reducing feature complexity, or increasing regularization helps shrink variance.`,
    },
    {
      pageNumber: 5,
      content: `Regularization (L1 Lasso, L2 Ridge) & Cross-Validation

Regularization combats overfitting by penalizing large parameter magnitudes in the objective function, trading a modest increase in bias for a substantial reduction in variance.

L2 Regularization (Ridge Regression) adds a squared Euclidean norm penalty:
J_ridge(theta) = MSE(theta) + (lambda / (2m)) * sum_{j=1..n} theta_j^2.
Ridge shrinks weights smoothly toward zero (never typically exact zero) and guarantees that (X^T X + lambda I) is invertible even when features are collinear. The intercept theta_0 is excluded from regularization.

L1 Regularization (Lasso Regression) adds an absolute-value penalty:
J_lasso(theta) = MSE(theta) + (lambda / m) * sum_{j=1..n} |theta_j|.
Because the L1 ball has sharp corners along coordinate axes, Lasso drives many irrelevant feature weights to exact zero, performing automatic feature selection and producing sparse models.

Hyperparameters like lambda must never be tuned on the held-out test set. Instead, use k-fold cross-validation: partition training data into k equal folds (commonly k = 5 or k = 10), train on k - 1 folds, validate on the remaining fold, and average validation scores across all k iterations before evaluating once on the untouched test set.`,
    },
    {
      pageNumber: 6,
      content: `Logistic Regression, Sigmoid & Binary Cross-Entropy

Despite its name, logistic regression is a linear classification algorithm that outputs calibrated probabilities in (0, 1). It passes the linear score z = theta^T x through the logistic sigmoid activation function:
sigma(z) = 1 / (1 + e^{-z}).

Key properties of sigmoid: sigma(0) = 0.5, as z -> +infinity sigma(z) -> 1, and as z -> -infinity sigma(z) -> 0. Its derivative has the convenient algebraic form sigma'(z) = sigma(z)(1 - sigma(z)). Using a threshold of 0.5 yields a linear decision boundary defined by theta^T x = 0.

Using MSE with a sigmoid output creates a non-convex loss surface riddled with local minima. Therefore, logistic regression uses Binary Cross-Entropy (log loss), which is strictly convex:
J(theta) = -(1/m) * sum_{i=1..m} [ y^(i) log(h(x^(i))) + (1 - y^(i)) log(1 - h(x^(i))) ].

Binary cross-entropy heavily penalizes confident wrong predictions (for example, predicting probability 0.01 when the true label is 1 incurs a steep logarithmic loss). For K > 2 mutually exclusive classes, logistic regression generalizes to Softmax Regression using Categorical Cross-Entropy.`,
    },
    {
      pageNumber: 7,
      content: `Evaluation Metrics (Precision, Recall, F1, ROC-AUC)

Accuracy = (TP + TN) / (TP + TN + FP + FN) is misleading on imbalanced datasets. If only 1% of credit card transactions are fraudulent, a naive model predicting "legitimate" every time achieves 99% accuracy while catching zero fraud.

Confusion matrix derived metrics:
- Precision = TP / (TP + FP): of all instances predicted positive, what fraction are truly positive? Crucial when false positives are costly (e.g., spam filters blocking important emails).
- Recall (Sensitivity / TPR) = TP / (TP + FN): of all actual positive instances, what fraction did the model detect? Crucial when false negatives are dangerous (e.g., cancer screening).
- F1 Score = 2 * (Precision * Recall) / (Precision + Recall): the harmonic mean of precision and recall, rewarding models that perform well on both rather than gaming one.

Threshold-independent curves:
- ROC Curve plots True Positive Rate (Recall) against False Positive Rate (FP / (FP + TN)) across all probability thresholds. AUC (Area Under the Curve) measures ranking quality: 1.0 is perfect, 0.5 is random guessing.
- Precision-Recall (PR) Curve is often more informative than ROC on severely imbalanced datasets because it focuses strictly on the minority positive class.`,
    },
    {
      pageNumber: 8,
      content: `Decision Trees, Information Gain & Random Forests

Decision trees recursively partition feature space using axis-aligned splits (e.g., x_j <= t) to create pure leaf nodes. They handle both numerical and categorical features naturally and require no feature scaling.

Splitting criteria measure node impurity reduction:
- Entropy: H(S) = -sum_{k} p_k log_2(p_k), where p_k is the fraction of class k examples.
- Information Gain: IG(S, A) = H(S) - sum_{v} (|S_v| / |S|) H(S_v). Trees greedily pick the split maximizing information gain.
- Gini Impurity: G(S) = 1 - sum_{k} p_k^2, computationally faster than entropy because it avoids logarithms and is the default in scikit-learn.

Unconstrained decision trees easily overfit (high variance) by growing deep leaves memorizing individual samples. Pruning, setting max_depth, or enforcing min_samples_leaf helps control complexity.

Random Forests are an ensemble bagging method that trains B independent decision trees on bootstrap samples of the data, while considering only a random subset of sqrt(n) features at each split. Decorrelating the trees dramatically lowers variance without significantly raising bias. Gradient Boosted Decision Trees (e.g., XGBoost) instead build shallow trees sequentially, each correcting the residual errors of prior trees to reduce bias.`,
    },
  ];

  const totalWords = lecturePages.reduce((sum, p) => sum + countWords(p.content), 0);

  const topics: StoredTopic[] = [
    {
      id: "topic-linear",
      documentId: docId,
      name: "Linear Regression",
      description: "Hypothesis formulation, MSE cost function, MLE connection, and Normal Equations.",
      masteryScore: 89,
      sourcePages: [1, 2],
    },
    {
      id: "topic-gd",
      documentId: docId,
      name: "Gradient Descent",
      description: "Learning rate dynamics, batch/SGD/mini-batch variants, and feature scaling.",
      masteryScore: 77,
      sourcePages: [3],
    },
    {
      id: "topic-bv",
      documentId: docId,
      name: "Bias-Variance Tradeoff",
      description: "Error decomposition, overfitting vs underfitting diagnostics, and learning curves.",
      masteryScore: 38,
      sourcePages: [4],
    },
    {
      id: "topic-reg",
      documentId: docId,
      name: "Regularization & Cross-Validation",
      description: "L1 Lasso sparsity, L2 Ridge shrinkage, and k-fold validation workflows.",
      masteryScore: 52,
      sourcePages: [5],
    },
    {
      id: "topic-logistic",
      documentId: docId,
      name: "Logistic Regression",
      description: "Sigmoid activation, linear decision boundaries, and binary cross-entropy loss.",
      masteryScore: 68,
      sourcePages: [6],
    },
    {
      id: "topic-metrics",
      documentId: docId,
      name: "Evaluation Metrics",
      description: "Precision, recall, F1 score, ROC-AUC, and class imbalance pitfalls.",
      masteryScore: 83,
      sourcePages: [7],
    },
    {
      id: "topic-trees",
      documentId: docId,
      name: "Decision Trees & Ensembles",
      description: "Entropy, information gain, Gini impurity, Random Forests, and boosting.",
      masteryScore: 61,
      sourcePages: [8],
    },
  ];

  const flashcards: StoredFlashcard[] = [
    {
      id: "fc-1",
      documentId: docId,
      topicId: "topic-bv",
      front: "What are the three components of expected generalization error on unseen test data?",
      back: "Expected error decomposes into Bias² (underfitting from rigid assumptions), Variance (overfitting from sensitivity to training noise), and Irreducible Error (σ², intrinsic label noise).",
      pageNumber: 4,
      repetitions: 1,
      interval: 1,
      easeFactor: 2.36,
      nextReviewDate: daysAgo(1),
      lastReviewedAt: daysAgo(2),
      totalReviews: 3,
      correctReviews: 1,
    },
    {
      id: "fc-2",
      documentId: docId,
      topicId: "topic-bv",
      front: "A model achieves 1% training error and 28% validation error. What is happening, and what fixes it?",
      back: "High Variance (overfitting). Effective fixes include collecting more training data, reducing feature complexity, or increasing regularization (e.g., L1/L2).",
      pageNumber: 4,
      repetitions: 0,
      interval: 1,
      easeFactor: 2.22,
      nextReviewDate: daysAgo(0),
      lastReviewedAt: daysAgo(1),
      totalReviews: 4,
      correctReviews: 1,
    },
    {
      id: "fc-3",
      documentId: docId,
      topicId: "topic-reg",
      front: "Why does L1 (Lasso) regularization produce sparse models while L2 (Ridge) does not?",
      back: "L1 uses an absolute-value penalty whose constraint region has sharp corners on the coordinate axes, driving irrelevant weights to exact zero. L2 shrinks weights smoothly toward zero.",
      pageNumber: 5,
      repetitions: 1,
      interval: 1,
      easeFactor: 2.36,
      nextReviewDate: daysAgo(0),
      lastReviewedAt: daysAgo(1),
      totalReviews: 2,
      correctReviews: 1,
    },
    {
      id: "fc-4",
      documentId: docId,
      topicId: "topic-reg",
      front: "Is the intercept term θ₀ typically regularized in Ridge or Lasso regression?",
      back: "No. Regularization penalizes feature weights θ₁…θₙ while excluding θ₀ so the model isn't biased toward predicting zero mean targets.",
      pageNumber: 5,
      repetitions: 0,
      interval: 0,
      easeFactor: 2.5,
      nextReviewDate: daysAgo(0),
      lastReviewedAt: null,
      totalReviews: 0,
      correctReviews: 0,
    },
    {
      id: "fc-5",
      documentId: docId,
      topicId: "topic-logistic",
      front: "Why does logistic regression use Binary Cross-Entropy instead of MSE?",
      back: "Pairing MSE with the nonlinear sigmoid function creates a non-convex cost surface with local minima. Binary Cross-Entropy (log loss) is strictly convex and strongly penalizes confident wrong predictions.",
      pageNumber: 6,
      repetitions: 1,
      interval: 1,
      easeFactor: 2.5,
      nextReviewDate: daysAgo(0),
      lastReviewedAt: daysAgo(1),
      totalReviews: 2,
      correctReviews: 1,
    },
    {
      id: "fc-6",
      documentId: docId,
      topicId: "topic-trees",
      front: "How does a Random Forest decorrelate its individual trees during bagging?",
      back: "Each tree trains on a bootstrap sample of the dataset AND considers only a random subset of √n features at every split, substantially lowering ensemble variance.",
      pageNumber: 8,
      repetitions: 1,
      interval: 1,
      easeFactor: 2.5,
      nextReviewDate: daysAgo(0),
      lastReviewedAt: daysAgo(1),
      totalReviews: 3,
      correctReviews: 2,
    },
    {
      id: "fc-7",
      documentId: docId,
      topicId: "topic-linear",
      front: "What is the time complexity of the Normal Equations θ = (XᵀX)⁻¹Xᵀy, and when might XᵀX be singular?",
      back: "Matrix inversion costs O(n³). XᵀX is singular when features are linearly dependent (redundant) or when there are more features than examples (n > m).",
      pageNumber: 2,
      repetitions: 3,
      interval: 12,
      easeFactor: 2.6,
      nextReviewDate: daysFromNow(9),
      lastReviewedAt: daysAgo(3),
      totalReviews: 4,
      correctReviews: 4,
    },
    {
      id: "fc-8",
      documentId: docId,
      topicId: "topic-linear",
      front: "Under what noise assumption is minimizing MSE equivalent to Maximum Likelihood Estimation (MLE)?",
      back: "When target errors ε⁽ⁱ⁾ are independent and identically distributed (i.i.d.) Gaussian noise N(0, σ²).",
      pageNumber: 2,
      repetitions: 2,
      interval: 6,
      easeFactor: 2.5,
      nextReviewDate: daysFromNow(4),
      lastReviewedAt: daysAgo(2),
      totalReviews: 3,
      correctReviews: 3,
    },
    {
      id: "fc-9",
      documentId: docId,
      topicId: "topic-gd",
      front: "How does feature scaling improve gradient descent convergence?",
      back: "Standardization transforms elongated elliptical cost contours into nearly circular contours, eliminating zig-zag oscillations and allowing larger, more direct steps toward the minimum.",
      pageNumber: 3,
      repetitions: 2,
      interval: 6,
      easeFactor: 2.46,
      nextReviewDate: daysFromNow(5),
      lastReviewedAt: daysAgo(1),
      totalReviews: 3,
      correctReviews: 2,
    },
    {
      id: "fc-10",
      documentId: docId,
      topicId: "topic-gd",
      front: "Compare Batch, Stochastic (SGD), and Mini-Batch Gradient Descent.",
      back: "Batch computes the exact gradient over all m rows (smooth, slow); SGD updates from 1 row (fast, noisy oscillations); Mini-Batch averages over small batches (e.g., 32–256) to balance speed and GPU vectorization.",
      pageNumber: 3,
      repetitions: 3,
      interval: 10,
      easeFactor: 2.5,
      nextReviewDate: daysFromNow(7),
      lastReviewedAt: daysAgo(3),
      totalReviews: 4,
      correctReviews: 3,
    },
    {
      id: "fc-11",
      documentId: docId,
      topicId: "topic-metrics",
      front: "When should you prioritize Recall over Precision?",
      back: "Prioritize Recall (TP / (TP + FN)) when false negatives are costly or dangerous — such as cancer screening or fraud alerts — where missing an actual positive carries severe risk.",
      pageNumber: 7,
      repetitions: 3,
      interval: 14,
      easeFactor: 2.6,
      nextReviewDate: daysFromNow(10),
      lastReviewedAt: daysAgo(0),
      totalReviews: 5,
      correctReviews: 4,
    },
    {
      id: "fc-12",
      documentId: docId,
      topicId: "topic-trees",
      front: "Why is Gini Impurity often preferred over Entropy as a default splitting criterion?",
      back: "Gini Impurity (1 − Σpₖ²) avoids computing logarithms, making it computationally faster while producing very similar split decisions to Entropy.",
      pageNumber: 8,
      repetitions: 2,
      interval: 6,
      easeFactor: 2.4,
      nextReviewDate: daysFromNow(4),
      lastReviewedAt: daysAgo(2),
      totalReviews: 3,
      correctReviews: 2,
    },
  ];

  const exam1Id = "seed-exam-1";
  const exam2Id = "seed-exam-2";

  const exams: StoredExamAttempt[] = [
    {
      id: exam1Id,
      title: "CS229 Midterm Practice #1",
      mode: "timed",
      documentIds: [docId],
      focusTopicId: null,
      questionCount: 6,
      durationSeconds: 900,
      remainingSeconds: 215,
      status: "completed",
      scorePercent: 66.7,
      correctCount: 4,
      currentDifficulty: "medium",
      startedAt: daysAgo(2),
      completedAt: new Date(now.getTime() - 2 * 86_400_000 + 685_000).toISOString(),
    },
    {
      id: exam2Id,
      title: "Adaptive Drills — Core ML Concepts",
      mode: "adaptive",
      documentIds: [docId],
      focusTopicId: null,
      questionCount: 5,
      durationSeconds: 600,
      remainingSeconds: 192,
      status: "completed",
      scorePercent: 80.0,
      correctCount: 4,
      currentDifficulty: "hard",
      startedAt: daysAgo(1),
      completedAt: new Date(now.getTime() - 1 * 86_400_000 + 408_000).toISOString(),
    },
  ];

  const examQuestions: StoredExamQuestion[] = [
    {
      id: "sq-1",
      examAttemptId: exam1Id,
      documentId: docId,
      topicId: "topic-linear",
      orderIndex: 0,
      type: "mcq",
      difficulty: "easy",
      prompt: "Which assumption makes minimizing MSE mathematically equivalent to Maximum Likelihood Estimation (MLE)?",
      options: [
        "Uniformly distributed target errors",
        "i.i.d. Gaussian target errors N(0, sigma^2)",
        "Exponentially distributed residuals",
        "Zero correlation between input features and targets",
      ],
      correctAnswer: "i.i.d. Gaussian target errors N(0, sigma^2)",
      rubric: null,
      explanation: "Assuming independent identically distributed Gaussian noise N(0, sigma^2) yields a log-likelihood whose maximization reduces directly to minimizing MSE [p. 2].",
      pageNumber: 2,
      userAnswer: "i.i.d. Gaussian target errors N(0, sigma^2)",
      isFlagged: false,
      isCorrect: true,
      aiFeedback: "Correct! Assuming i.i.d. Gaussian noise reduces MLE directly to MSE [p. 2].",
      score: 1,
    },
    {
      id: "sq-2",
      examAttemptId: exam1Id,
      documentId: docId,
      topicId: "topic-bv",
      orderIndex: 1,
      type: "mcq",
      difficulty: "medium",
      prompt: "If both training error and validation error plateau at a high value, which condition is indicated?",
      options: [
        "High variance (overfitting)",
        "High bias (underfitting)",
        "Data leakage into the test set",
        "Optimal model capacity",
      ],
      correctAnswer: "High bias (underfitting)",
      rubric: null,
      explanation: "When training and validation error converge closely at a high level, the model lacks capacity and suffers from high bias [p. 4].",
      pageNumber: 4,
      userAnswer: "High variance (overfitting)",
      isFlagged: true,
      isCorrect: false,
      aiFeedback: "Incorrect. High bias causes both training and validation errors to stay high [p. 4].",
      score: 0,
    },
    {
      id: "sq-3",
      examAttemptId: exam1Id,
      documentId: docId,
      topicId: "topic-reg",
      orderIndex: 2,
      type: "mcq",
      difficulty: "medium",
      prompt: "Which regularization method automatically performs feature selection by shrinking irrelevant weights to exact zero?",
      options: [
        "L2 Ridge Regression",
        "L1 Lasso Regression",
        "Standardization",
        "Bootstrap aggregation",
      ],
      correctAnswer: "L1 Lasso Regression",
      rubric: null,
      explanation: "The L1 penalty has sharp corners on the coordinate axes, driving irrelevant feature coefficients to exact zero [p. 5].",
      pageNumber: 5,
      userAnswer: "L2 Ridge Regression",
      isFlagged: false,
      isCorrect: false,
      aiFeedback: "Incorrect. L1 Lasso produces sparse weights with exact zeros [p. 5].",
      score: 0,
    },
    {
      id: "sq-4",
      examAttemptId: exam1Id,
      documentId: docId,
      topicId: "topic-gd",
      orderIndex: 3,
      type: "mcq",
      difficulty: "easy",
      prompt: "What happens if the learning rate alpha in gradient descent is set too large?",
      options: [
        "Convergence slows down safely",
        "Updates can overshoot the minimum and diverge",
        "Features are automatically scaled",
        "The Hessian matrix becomes singular",
      ],
      correctAnswer: "Updates can overshoot the minimum and diverge",
      rubric: null,
      explanation: "An overly large step size causes parameter updates to jump past the valley and diverge [p. 3].",
      pageNumber: 3,
      userAnswer: "Updates can overshoot the minimum and diverge",
      isFlagged: false,
      isCorrect: true,
      aiFeedback: "Correct! Overshooting and divergence occur when alpha is too large [p. 3].",
      score: 1,
    },
    {
      id: "sq-5",
      examAttemptId: exam1Id,
      documentId: docId,
      topicId: "topic-metrics",
      orderIndex: 4,
      type: "mcq",
      difficulty: "medium",
      prompt: "What is the F1 score?",
      options: [
        "Arithmetic mean of accuracy and specificity",
        "Harmonic mean of precision and recall",
        "Ratio of true negatives to false positives",
        "Area under the ROC curve",
      ],
      correctAnswer: "Harmonic mean of precision and recall",
      rubric: null,
      explanation: "F1 = 2 * (Precision * Recall) / (Precision + Recall) [p. 7].",
      pageNumber: 7,
      userAnswer: "Harmonic mean of precision and recall",
      isFlagged: false,
      isCorrect: true,
      aiFeedback: "Correct! F1 balances precision and recall via the harmonic mean [p. 7].",
      score: 1,
    },
    {
      id: "sq-6",
      examAttemptId: exam1Id,
      documentId: docId,
      topicId: "topic-logistic",
      orderIndex: 5,
      type: "mcq",
      difficulty: "medium",
      prompt: "What is the output range and midpoint of the logistic sigmoid function sigma(z)?",
      options: [
        "(-1, 1) with sigma(0) = 0",
        "(0, 1) with sigma(0) = 0.5",
        "[0, +inf) with sigma(0) = 1",
        "(-inf, +inf) with sigma(0) = 0.5",
      ],
      correctAnswer: "(0, 1) with sigma(0) = 0.5",
      rubric: null,
      explanation: "The sigmoid maps real scores to calibrated probabilities in (0, 1) with sigma(0) = 0.5 [p. 6].",
      pageNumber: 6,
      userAnswer: "(0, 1) with sigma(0) = 0.5",
      isFlagged: false,
      isCorrect: true,
      aiFeedback: "Correct! sigma(0) = 0.5 and range is (0, 1) [p. 6].",
      score: 1,
    },
    {
      id: "sq-7",
      examAttemptId: exam2Id,
      documentId: docId,
      topicId: "topic-linear",
      orderIndex: 0,
      type: "mcq",
      difficulty: "medium",
      prompt: "What is the computational complexity of inverting X^T X in the Normal Equations for n features?",
      options: ["O(n)", "O(n log n)", "O(n^2)", "O(n^3)"],
      correctAnswer: "O(n^3)",
      rubric: null,
      explanation: "Matrix inversion scales cubically with feature count n [p. 2].",
      pageNumber: 2,
      userAnswer: "O(n^3)",
      isFlagged: false,
      isCorrect: true,
      aiFeedback: "Correct! O(n^3) inversion becomes costly beyond ~10,000 features [p. 2].",
      score: 1,
    },
    {
      id: "sq-8",
      examAttemptId: exam2Id,
      documentId: docId,
      topicId: "topic-metrics",
      orderIndex: 1,
      type: "mcq",
      difficulty: "medium",
      prompt: "On a dataset with only 1% positive fraud examples, why is a Precision-Recall curve often preferred over ROC?",
      options: [
        "PR curves include true negatives explicitly",
        "PR curves focus strictly on the minority positive class",
        "ROC curves cannot be computed for binary classifiers",
        "PR AUC is always equal to accuracy",
      ],
      correctAnswer: "PR curves focus strictly on the minority positive class",
      rubric: null,
      explanation: "PR curves isolate minority positive class performance under severe imbalance [p. 7].",
      pageNumber: 7,
      userAnswer: "PR curves focus strictly on the minority positive class",
      isFlagged: false,
      isCorrect: true,
      aiFeedback: "Correct! PR curves avoid being inflated by huge TN counts [p. 7].",
      score: 1,
    },
    {
      id: "sq-9",
      examAttemptId: exam2Id,
      documentId: docId,
      topicId: "topic-bv",
      orderIndex: 2,
      type: "short_answer",
      difficulty: "hard",
      prompt: "Explain why adding more training data rarely fixes a high-bias model.",
      options: null,
      correctAnswer: "A high-bias model underfits because its assumptions are too rigid. Even with infinite data, both training and validation error remain high.",
      rubric: "Must mention underfitting/rigid assumptions and high training + validation error.",
      explanation: "Adding more data reduces variance, not systematic underfitting [p. 4].",
      pageNumber: 4,
      userAnswer: "Because the model is too simple to fit the data even with more rows.",
      isFlagged: false,
      isCorrect: false,
      aiFeedback: "Partial credit (50%): Good intuition that the model is too simple. Mention high bias, underfitting, and that both train and validation error stay high [p. 4].",
      score: 0.5,
    },
    {
      id: "sq-10",
      examAttemptId: exam2Id,
      documentId: docId,
      topicId: "topic-gd",
      orderIndex: 3,
      type: "mcq",
      difficulty: "medium",
      prompt: "Which gradient descent variant balances fast per-step updates with GPU vectorization efficiency?",
      options: [
        "Batch Gradient Descent",
        "Stochastic Gradient Descent",
        "Mini-Batch Gradient Descent",
        "Normal Equations",
      ],
      correctAnswer: "Mini-Batch Gradient Descent",
      rubric: null,
      explanation: "Mini-batch GD averages over small batches (32–256) to exploit GPU hardware [p. 3].",
      pageNumber: 3,
      userAnswer: "Mini-Batch Gradient Descent",
      isFlagged: false,
      isCorrect: true,
      aiFeedback: "Correct! Mini-batch balances speed and stability [p. 3].",
      score: 1,
    },
    {
      id: "sq-11",
      examAttemptId: exam2Id,
      documentId: docId,
      topicId: "topic-trees",
      orderIndex: 4,
      type: "mcq",
      difficulty: "hard",
      prompt: "How do Gradient Boosted Decision Trees (e.g., XGBoost) differ from Random Forests?",
      options: [
        "Boosting trains trees independently in parallel",
        "Boosting trains shallow trees sequentially on residual errors to reduce bias",
        "Boosting removes the need for any splitting criterion",
        "Boosting only works for unsupervised clustering",
      ],
      correctAnswer: "Boosting trains shallow trees sequentially on residual errors to reduce bias",
      rubric: null,
      explanation: "Random Forests bag independent trees to lower variance; boosting builds sequential trees correcting residuals to lower bias [p. 8].",
      pageNumber: 8,
      userAnswer: "Boosting trains shallow trees sequentially on residual errors to reduce bias",
      isFlagged: false,
      isCorrect: true,
      aiFeedback: "Correct! Boosting reduces bias sequentially [p. 8].",
      score: 1,
    },
  ];

  return {
    documents: [
      {
        id: docId,
        title: "Introduction to Machine Learning (CS229 Notes)",
        fileName: "cs229-intro-to-ml.pdf",
        sourceType: "pdf",
        pageCount: lecturePages.length,
        wordCount: totalWords,
        createdAt: daysAgo(3),
        updatedAt: daysAgo(0),
      },
    ],
    pages: lecturePages.map((p) => ({
      id: `page-${p.pageNumber}`,
      documentId: docId,
      pageNumber: p.pageNumber,
      content: p.content,
      wordCount: countWords(p.content),
    })),
    topics,
    cornells: [
      {
        id: "cornell-seed-1",
        documentId: docId,
        cues: [
          { question: "How do supervised, unsupervised, and reinforcement learning differ?", tag: "Fundamentals", pageNumber: 1 },
          { question: "When should you use Normal Equations vs Gradient Descent?", tag: "Optimization", pageNumber: 2 },
          { question: "Why is feature scaling critical for gradient descent?", tag: "Preprocessing", pageNumber: 3 },
          { question: "How do you diagnose High Bias vs High Variance on learning curves?", tag: "Exam High-Yield", pageNumber: 4 },
          { question: "What is the key geometric difference between L1 Lasso and L2 Ridge?", tag: "Regularization", pageNumber: 5 },
          { question: "Why can't MSE be used with sigmoid in Logistic Regression?", tag: "Classification", pageNumber: 6 },
          { question: "Why is accuracy misleading on imbalanced classification datasets?", tag: "Metrics", pageNumber: 7 },
          { question: "How do Random Forests reduce variance compared to a single Decision Tree?", tag: "Ensembles", pageNumber: 8 },
        ],
        notes: [
          {
            heading: "ML Task Taxonomy",
            bullets: [
              "Supervised learning maps labeled pairs (x, y) to continuous outputs (regression) or discrete labels (classification) [p. 1].",
              "Unsupervised learning extracts structure (k-means clusters, PCA) from unlabeled features x [p. 1].",
              "Reinforcement learning trains agents through sequential environment rewards and penalties [p. 1].",
            ],
          },
          {
            heading: "Linear Regression & Normal Equations",
            bullets: [
              "MSE cost J(theta) = (1/2m) sum(h(x) - y)^2 corresponds to MLE under Gaussian noise [p. 2].",
              "Closed-form solution theta = (X^T X)^-1 X^T y costs O(n^3) — practical roughly when n < 10,000 [p. 2].",
              "Singular X^T X occurs with collinear features or n > m; fix via regularization or pseudoinverse [p. 2].",
            ],
          },
          {
            heading: "Gradient Descent Mechanics",
            bullets: [
              "Learning rate alpha too small causes slow convergence; too large causes overshooting and divergence [p. 3].",
              "Batch uses all m rows, SGD uses 1 row (noisy but fast), Mini-Batch balances speed and GPU vectorization [p. 3].",
              "Standardize features z = (x - mu)/sigma so elongated elliptical contours become circular [p. 3].",
            ],
          },
          {
            heading: "Bias-Variance & Regularization",
            bullets: [
              "Expected test error = Bias^2 + Variance + Irreducible Noise [p. 4].",
              "High Bias (underfitting): train & val errors both high — add features or model capacity [p. 4].",
              "High Variance (overfitting): low train error, high val error — gather more data or regularize [p. 4].",
              "L2 Ridge shrinks weights smoothly; L1 Lasso creates exact zeros for feature selection [p. 5].",
              "Tune lambda via k-fold cross-validation (k=5 or 10), never on the held-out test set [p. 5].",
            ],
          },
          {
            heading: "Logistic Regression & Evaluation",
            bullets: [
              "Sigmoid sigma(z) = 1 / (1 + e^-z) squashes linear scores to calibrated probabilities in (0, 1) [p. 6].",
              "MSE + sigmoid is non-convex; Binary Cross-Entropy (log loss) restores strict convexity [p. 6].",
              "Use Precision (FP cost), Recall (FN cost), and F1 (harmonic mean) when classes are imbalanced [p. 7].",
              "ROC-AUC tracks ranking across thresholds; PR curves are sharper under severe class imbalance [p. 7].",
            ],
          },
          {
            heading: "Decision Trees & Ensembles",
            bullets: [
              "Splits maximize Information Gain using Entropy or faster Gini Impurity; no feature scaling needed [p. 8].",
              "Random Forests average B trees trained on bootstrap samples with sqrt(n) random features per split [p. 8].",
              "Gradient Boosting (e.g., XGBoost) fits sequential trees to residual errors to lower bias [p. 8].",
            ],
          },
        ],
        summary:
          "This lecture covers the core pillars of classical machine learning: framing supervised vs unsupervised tasks [p. 1], fitting linear models via Normal Equations [p. 2] or scaled Gradient Descent [p. 3], diagnosing overfitting via Bias-Variance decomposition [p. 4] and L1/L2 regularization with k-fold cross-validation [p. 5], modeling binary probabilities with convex cross-entropy loss [p. 6], selecting imbalance-safe evaluation metrics [p. 7], and combining high-variance trees into Random Forests or boosted ensembles [p. 8].",
        updatedAt: now.toISOString(),
      },
    ],
    flashcards,
    exams,
    examQuestions,
    chats: [
      {
        id: "chat-1",
        documentId: docId,
        role: "user",
        content: "How can I tell if my model is overfitting, and what regularization method should I try?",
        citedPages: [],
        createdAt: daysAgo(0),
      },
      {
        id: "chat-2",
        documentId: docId,
        role: "assistant",
        content:
          "You can diagnose **overfitting (high variance)** using learning curves: training error will be very low while validation error stays significantly higher, leaving a wide generalization gap [p. 4].\n\nTo fix it, consider collecting more training data, reducing feature complexity, or applying regularization [p. 4]. Regularization penalizes large parameter magnitudes to trade a modest increase in bias for lower variance [p. 5]:\n- **L2 Regularization (Ridge)** shrinks weights smoothly toward zero and guarantees (XᵀX + λI) stays invertible under collinear features [p. 5].\n- **L1 Regularization (Lasso)** drives irrelevant feature weights to exact zero, giving you automatic feature selection and sparse models [p. 5].\n\nRemember to tune the hyperparameter λ using **k-fold cross-validation** rather than the held-out test set [p. 5].",
        citedPages: [4, 5],
        createdAt: new Date(now.getTime() + 1500).toISOString(),
      },
    ],
  };
}

let memoryDB: StaticDB | null = null;

function loadDB(): StaticDB {
  if (typeof window === "undefined") {
    if (!memoryDB) memoryDB = createSeedDB();
    return memoryDB;
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      return JSON.parse(raw) as StaticDB;
    }
  } catch {
    // ignore storage errors
  }
  const seeded = createSeedDB();
  saveDB(seeded);
  return seeded;
}

function saveDB(db: StaticDB): void {
  memoryDB = db;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
    } catch {
      // ignore quota errors
    }
  }
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function extractSentences(text: string): string[] {
  return text
    .replace(/\r\n/g, "\n")
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.replace(/^[-*•]\s*/, "").replace(/^#+\s*/, "").trim())
    .filter((s) => s.length >= 28 && s.length <= 260);
}

function derivePageHeading(content: string, fallbackIndex: number): string {
  const firstLine = content
    .split("\n")
    .map((l) => l.replace(/^#+\s*/, "").trim())
    .find((l) => l.length >= 3);
  if (firstLine && firstLine.length <= 68 && !firstLine.endsWith(".")) {
    return firstLine.replace(/[:\-–]+$/, "").trim();
  }
  const topTerms = Array.from(new Set(tokenize(content))).slice(0, 3);
  if (topTerms.length > 0) {
    return topTerms.map((t) => t.charAt(0).toUpperCase() + t.slice(1)).join(" ");
  }
  return `Section ${fallbackIndex}`;
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

async function parseUploadedFileInBrowser(file: File): Promise<{
  pages: IndexedPage[];
  sourceType: "pdf" | "pptx" | "text";
}> {
  const ext = file.name.toLowerCase().split(".").pop() ?? "";

  if (ext === "txt" || ext === "md") {
    const text = await file.text();
    const pages = splitRawTextIntoPages(text);
    return { pages, sourceType: "text" };
  }

  if (ext === "pptx") {
    const buf = await file.arrayBuffer();
    const zip = await JSZip.loadAsync(buf);
    const slideEntries = Object.keys(zip.files)
      .map((p) => {
        const m = p.match(/^ppt\/slides\/slide(\d+)\.xml$/i);
        return m ? { path: p, index: Number(m[1]) } : null;
      })
      .filter((x): x is { path: string; index: number } => x !== null)
      .sort((a, b) => a.index - b.index);

    const pages: IndexedPage[] = [];
    for (const entry of slideEntries) {
      const xml = await zip.files[entry.path].async("text");
      const paras = xml.match(/<a:p\b[^>]*>[\s\S]*?<\/a:p>/gi) ?? [];
      const lines = paras
        .map((para) =>
          (para.match(/<a:t\b[^>]*>([\s\S]*?)<\/a:t>/gi) ?? [])
            .map((t) => decodeXmlEntities(t.replace(/<[^>]+>/g, "")))
            .join("")
            .trim()
        )
        .filter(Boolean);
      const content = lines.join("\n").trim();
      if (content) {
        pages.push({
          pageNumber: entry.index,
          content,
          wordCount: countWords(content),
        });
      }
    }
    return { pages, sourceType: "pptx" };
  }

  if (ext === "pdf") {
    // Lightweight client-side text extraction for uncompressed PDFs; advise pasting/local mode for binary-compressed PDFs
    const bytes = new Uint8Array(await file.arrayBuffer());
    const raw = new TextDecoder("latin1").decode(bytes);
    const matches = raw.match(/\(([^()\\]{6,220})\)\s*Tj/g) ?? [];
    const extracted = matches
      .map((m) => m.replace(/^\(/, "").replace(/\)\s*Tj$/, "").trim())
      .filter((s) => /[a-zA-Z]{3,}/.test(s))
      .join(" ");
    if (extracted.length >= 40) {
      return { pages: splitRawTextIntoPages(extracted), sourceType: "pdf" };
    }
    throw new Error(
      "On the static GitHub Pages demo, binary-compressed PDFs can't run server-side pdf-parse. Upload a .pptx / .md / .txt file, paste your lecture text, or run the full-stack app locally for full PDF parsing."
    );
  }

  throw new Error(`Unsupported file type ".${ext}". Please upload .pdf, .pptx, .txt, or .md.`);
}

function buildCornell(title: string, docId: string, pages: IndexedPage[]): StoredCornell {
  const cues: CornellCue[] = [];
  const notes: CornellNoteSection[] = [];
  const parts: string[] = [];
  for (const p of pages) {
    const heading = derivePageHeading(p.content, p.pageNumber);
    const sents = extractSentences(p.content).slice(0, 4);
    if (!sents.length) sents.push(p.content.slice(0, 180));
    cues.push({
      question: `What are the core takeaways for "${heading}"?`,
      tag: p.pageNumber === 1 ? "Fundamentals" : "Key Concept",
      pageNumber: p.pageNumber,
    });
    notes.push({
      heading,
      bullets: sents.map((s) =>
        s.includes("[p.") ? s : `${s.replace(/\.+$/, "")} ${formatCitation(p.pageNumber)}.`
      ),
    });
    parts.push(`${heading} ${formatCitation(p.pageNumber)}`);
  }
  return {
    id: uid("cornell"),
    documentId: docId,
    cues,
    notes,
    summary: `This study sheet synthesizes "${title}" across ${pages.length} indexed ${
      pages.length === 1 ? "page" : "pages"
    }, covering ${parts.join(", ")}.`,
    updatedAt: new Date().toISOString(),
  };
}

function recalcTopic(db: StaticDB, topicId: string | null) {
  if (!topicId) return;
  const topic = db.topics.find((t) => t.id === topicId);
  if (!topic) return;
  const completedExamIds = new Set(
    db.exams.filter((e) => e.status === "completed").map((e) => e.id)
  );
  const qs = db.examQuestions.filter(
    (q) => q.topicId === topicId && completedExamIds.has(q.examAttemptId) && q.score !== null
  );
  const quizCorrect = qs.reduce((s, q) => s + (q.score ?? 0), 0);
  const fcs = db.flashcards.filter((f) => f.topicId === topicId);
  const { retention, hasReviews } = computeRetentionScore(fcs);
  topic.masteryScore = calculateTopicMastery({
    quizCorrect,
    quizTotal: qs.length,
    flashcardRetention: retention,
    hasFlashcardReviews: hasReviews,
  });
}

function gradeShort(
  userAnswer: string,
  correctAnswer: string,
  rubric: string | null,
  pageNumber: number
) {
  const ans = userAnswer.trim();
  const cite = formatCitation(pageNumber);
  if (!ans) {
    return {
      score: 0,
      isCorrect: false,
      feedback: `No answer provided. Expected key concept: ${correctAnswer} ${cite}`,
    };
  }
  const expected = Array.from(new Set([...tokenize(correctAnswer), ...tokenize(rubric ?? "")]));
  const student = new Set(tokenize(ans));
  const matched: string[] = [];
  const missed: string[] = [];
  for (const t of expected) {
    const hit =
      student.has(t) ||
      (t.length >= 4 && Array.from(student).some((st) => st.startsWith(t) || t.startsWith(st)));
    if (hit) matched.push(t);
    else missed.push(t);
  }
  const overlap = expected.length > 0 ? matched.length / expected.length : 0.5;
  const bonus = ans.split(/\s+/).length >= 8 ? 0.1 : 0;
  const score = Number(Math.min(1, overlap * 1.15 + bonus).toFixed(2));
  const isCorrect = score >= 0.65;
  return {
    score,
    isCorrect,
    feedback: isCorrect
      ? `Strong answer (${Math.round(score * 100)}%). Covered key concepts (${matched
          .slice(0, 4)
          .join(", ")}) matching the lecture ${cite}.`
      : `Partial/needs review (${Math.round(score * 100)}%). ${
          matched.length ? `Mentioned: ${matched.slice(0, 3).join(", ")}. ` : ""
        }Include: ${missed.slice(0, 4).join(", ")} ${cite}.`,
  };
}

function toDayKey(iso: string): string {
  const d = new Date(iso);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(
    d.getUTCDate()
  ).padStart(2, "0")}`;
}

function computeStreak(dates: string[]): number {
  if (!dates.length) return 0;
  const active = new Set(dates.map(toDayKey));
  const now = new Date();
  let cursor = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  if (!active.has(toDayKey(cursor.toISOString()))) {
    cursor = new Date(cursor.getTime() - 86_400_000);
    if (!active.has(toDayKey(cursor.toISOString()))) return 0;
  }
  let streak = 0;
  while (active.has(toDayKey(cursor.toISOString()))) {
    streak += 1;
    cursor = new Date(cursor.getTime() - 86_400_000);
  }
  return streak;
}

function formatExamOut(db: StaticDB, exam: StoredExamAttempt, includeQuestions = true) {
  const reveal = exam.status === "completed";
  const qs = db.examQuestions
    .filter((q) => q.examAttemptId === exam.id)
    .sort((a, b) => a.orderIndex - b.orderIndex)
    .map((q) => {
      const topic = db.topics.find((t) => t.id === q.topicId);
      const doc = db.documents.find((d) => d.id === q.documentId);
      const showDetail = reveal || (exam.mode === "adaptive" && q.isCorrect !== null);
      return {
        id: q.id,
        documentId: q.documentId,
        documentTitle: doc?.title ?? "Document",
        topicId: q.topicId,
        topicName: topic?.name ?? "General",
        orderIndex: q.orderIndex,
        type: q.type,
        difficulty: q.difficulty,
        prompt: q.prompt,
        options: q.options,
        pageNumber: q.pageNumber,
        userAnswer: q.userAnswer,
        isFlagged: q.isFlagged,
        isCorrect: q.isCorrect,
        score: q.score,
        aiFeedback: showDetail ? q.aiFeedback : null,
        correctAnswer: showDetail ? q.correctAnswer : null,
        rubric: showDetail ? q.rubric : null,
        explanation: showDetail ? q.explanation : null,
      };
    });

  return {
    ...exam,
    documentTitles: exam.documentIds
      .map((id) => db.documents.find((d) => d.id === id)?.title)
      .filter((t): t is string => Boolean(t)),
    ...(includeQuestions ? { questions: qs } : {}),
  };
}

function enrichCard(db: StaticDB, c: StoredFlashcard) {
  const topic = db.topics.find((t) => t.id === c.topicId);
  const doc = db.documents.find((d) => d.id === c.documentId);
  return {
    ...c,
    isDue: isCardDue(c.nextReviewDate),
    topic: topic ? { id: topic.id, name: topic.name } : null,
    document: { id: c.documentId, title: doc?.title ?? "", pageCount: doc?.pageCount ?? 1 },
  };
}

function createCardsForDoc(
  docId: string,
  title: string,
  pages: IndexedPage[],
  topics: StoredTopic[],
  count: number
): StoredFlashcard[] {
  const out: StoredFlashcard[] = [];
  const pool = topics.length ? topics : [{ id: null as string | null, name: title, sourcePages: [1] }];
  for (let i = 0; i < count; i++) {
    const t = pool[i % pool.length];
    const pNum = t.sourcePages[i % t.sourcePages.length] ?? pages[i % pages.length]?.pageNumber ?? 1;
    const page = pages.find((p) => p.pageNumber === pNum) ?? pages[0];
    if (!page) break;
    const sents = extractSentences(page.content);
    const chosen = sents[Math.floor(i / pool.length) % Math.max(1, sents.length)] ?? page.content.slice(0, 180);
    const heading = derivePageHeading(page.content, page.pageNumber);
    out.push({
      id: uid("fc"),
      documentId: docId,
      topicId: t.id,
      front:
        i % 2 === 0
          ? `Key Concept (${heading}): Explain the main idea from page ${page.pageNumber}.`
          : `Summarize a key exam takeaway about ${t.name}.`,
      back: `${chosen} ${formatCitation(page.pageNumber)}`,
      pageNumber: page.pageNumber,
      repetitions: 0,
      interval: 0,
      easeFactor: 2.5,
      nextReviewDate: new Date().toISOString(),
      lastReviewedAt: null,
      totalReviews: 0,
      correctReviews: 0,
    });
  }
  return out;
}

export async function handleStaticApiRequest(
  input: string,
  init?: RequestInit
): Promise<Response> {
  const db = loadDB();
  const method = (init?.method ?? "GET").toUpperCase();
  const url = new URL(input, "http://localhost");
  const path = url.pathname.replace(/\/+$/, "");

  const parseJsonBody = () => {
    if (!init?.body || typeof init.body !== "string") return {};
    try {
      return JSON.parse(init.body) as Record<string, unknown>;
    } catch {
      return {};
    }
  };

  try {
    // /api/documents
    if (path === "/api/documents") {
      if (method === "GET") {
        const now = new Date();
        const docs = [...db.documents]
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .map((d) => {
            const dTopics = db.topics.filter((t) => t.documentId === d.id);
            const dCards = db.flashcards.filter((f) => f.documentId === d.id);
            return {
              ...d,
              topicCount: dTopics.length,
              flashcardCount: dCards.length,
              dueFlashcardCount: dCards.filter((f) => isCardDue(f.nextReviewDate, now)).length,
              hasCornellNote: db.cornells.some((c) => c.documentId === d.id),
              topics: dTopics.map((t) => ({
                id: t.id,
                name: t.name,
                masteryScore: t.masteryScore,
              })),
            };
          });
        return jsonResponse({ documents: docs });
      }

      if (method === "POST") {
        let title = "Pasted Lecture Notes";
        let fileName: string | null = null;
        let sourceType: "pdf" | "pptx" | "text" = "text";
        let pages: IndexedPage[] = [];

        if (init?.body instanceof FormData) {
          const file = init.body.get("file");
          const titleField = init.body.get("title");
          if (typeof titleField === "string" && titleField.trim()) title = titleField.trim();
          if (file instanceof File && file.size > 0) {
            fileName = file.name;
            if (!titleField || !String(titleField).trim()) {
              title = file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
            }
            const parsed = await parseUploadedFileInBrowser(file);
            pages = parsed.pages;
            sourceType = parsed.sourceType;
          }
        } else {
          const body = parseJsonBody();
          title = String(body.title ?? title).trim() || "Pasted Lecture Notes";
          pages = splitRawTextIntoPages(String(body.rawText ?? ""));
        }

        if (!pages.length) {
          return jsonResponse({ error: "No readable text extracted." }, 400);
        }

        const docId = uid("doc");
        const now = new Date().toISOString();
        const wordCount = pages.reduce((s, p) => s + p.wordCount, 0);
        const doc: StoredDocument = {
          id: docId,
          title,
          fileName,
          sourceType,
          pageCount: pages.length,
          wordCount,
          createdAt: now,
          updatedAt: now,
        };
        db.documents.push(doc);
        for (const p of pages) {
          db.pages.push({
            id: uid("pg"),
            documentId: docId,
            pageNumber: p.pageNumber,
            content: p.content,
            wordCount: p.wordCount,
          });
        }

        const newTopics: StoredTopic[] = pages.slice(0, 8).map((p) => {
          const name = derivePageHeading(p.content, p.pageNumber).slice(0, 48);
          const sent = extractSentences(p.content)[0];
          return {
            id: uid("topic"),
            documentId: docId,
            name,
            description: sent ? sent.slice(0, 160) : `Core ideas from page ${p.pageNumber}.`,
            masteryScore: 0,
            sourcePages: [p.pageNumber],
          };
        });
        db.topics.push(...newTopics);

        const cornell = buildCornell(title, docId, pages);
        db.cornells.push(cornell);

        const cards = createCardsForDoc(
          docId,
          title,
          pages,
          newTopics,
          Math.min(12, Math.max(6, newTopics.length * 2))
        );
        db.flashcards.push(...cards);
        saveDB(db);

        return jsonResponse(
          {
            document: {
              ...doc,
              topicCount: newTopics.length,
              flashcardCount: cards.length,
              dueFlashcardCount: cards.length,
              hasCornellNote: true,
              topics: newTopics.map((t) => ({ id: t.id, name: t.name, masteryScore: 0 })),
            },
          },
          201
        );
      }
    }

    // /api/documents/[id]/cornell
    const cornellMatch = path.match(/^\/api\/documents\/([^/]+)\/cornell$/);
    if (cornellMatch) {
      const docId = cornellMatch[1];
      const doc = db.documents.find((d) => d.id === docId);
      if (!doc) return jsonResponse({ error: "Document not found." }, 404);
      if (method === "GET") {
        const note = db.cornells.find((c) => c.documentId === docId) ?? null;
        return jsonResponse({ cornellNote: note });
      }
      if (method === "POST") {
        const pages = db.pages.filter((p) => p.documentId === docId).sort((a, b) => a.pageNumber - b.pageNumber);
        const generated = buildCornell(doc.title, docId, pages);
        db.cornells = db.cornells.filter((c) => c.documentId !== docId);
        db.cornells.push(generated);
        saveDB(db);
        return jsonResponse({ cornellNote: generated });
      }
      if (method === "PUT") {
        const body = parseJsonBody();
        const updated: StoredCornell = {
          id: db.cornells.find((c) => c.documentId === docId)?.id ?? uid("cornell"),
          documentId: docId,
          cues: (body.cues as CornellCue[]) ?? [],
          notes: (body.notes as CornellNoteSection[]) ?? [],
          summary: String(body.summary ?? ""),
          updatedAt: new Date().toISOString(),
        };
        db.cornells = db.cornells.filter((c) => c.documentId !== docId);
        db.cornells.push(updated);
        saveDB(db);
        return jsonResponse({ cornellNote: updated });
      }
    }

    // /api/documents/[id]
    const docMatch = path.match(/^\/api\/documents\/([^/]+)$/);
    if (docMatch) {
      const id = docMatch[1];
      const doc = db.documents.find((d) => d.id === id);
      if (!doc) return jsonResponse({ error: "Document not found." }, 404);
      if (method === "GET") {
        return jsonResponse({
          document: {
            ...doc,
            pages: db.pages.filter((p) => p.documentId === id).sort((a, b) => a.pageNumber - b.pageNumber),
            topics: db.topics.filter((t) => t.documentId === id).sort((a, b) => a.masteryScore - b.masteryScore),
            hasCornellNote: db.cornells.some((c) => c.documentId === id),
            flashcardCount: db.flashcards.filter((f) => f.documentId === id).length,
            chatCount: db.chats.filter((c) => c.documentId === id).length,
          },
        });
      }
      if (method === "PATCH") {
        const body = parseJsonBody();
        doc.title = String(body.title ?? doc.title).trim() || doc.title;
        doc.updatedAt = new Date().toISOString();
        saveDB(db);
        return jsonResponse({ document: doc });
      }
      if (method === "DELETE") {
        db.documents = db.documents.filter((d) => d.id !== id);
        db.pages = db.pages.filter((p) => p.documentId !== id);
        db.topics = db.topics.filter((t) => t.documentId !== id);
        db.cornells = db.cornells.filter((c) => c.documentId !== id);
        db.flashcards = db.flashcards.filter((f) => f.documentId !== id);
        db.chats = db.chats.filter((c) => c.documentId !== id);
        db.examQuestions = db.examQuestions.filter((q) => q.documentId !== id);
        saveDB(db);
        return jsonResponse({ deleted: true, id });
      }
    }

    // /api/flashcards/[id]/review
    const reviewMatch = path.match(/^\/api\/flashcards\/([^/]+)\/review$/);
    if (reviewMatch && method === "POST") {
      const card = db.flashcards.find((f) => f.id === reviewMatch[1]);
      if (!card) return jsonResponse({ error: "Flashcard not found." }, 404);
      const body = parseJsonBody();
      const rating = String(body.rating ?? "good") as ReviewRating;
      const now = new Date();
      const sm2 = calculateSM2(
        { repetitions: card.repetitions, interval: card.interval, easeFactor: card.easeFactor },
        rating,
        now
      );
      card.repetitions = sm2.repetitions;
      card.interval = sm2.interval;
      card.easeFactor = sm2.easeFactor;
      card.nextReviewDate = sm2.nextReviewDate.toISOString();
      card.lastReviewedAt = now.toISOString();
      card.totalReviews += 1;
      if (sm2.quality >= 3) card.correctReviews += 1;
      recalcTopic(db, card.topicId);
      saveDB(db);
      return jsonResponse({ flashcard: enrichCard(db, card), sm2 });
    }

    // /api/flashcards/[id]
    const fcMatch = path.match(/^\/api\/flashcards\/([^/]+)$/);
    if (fcMatch) {
      const card = db.flashcards.find((f) => f.id === fcMatch[1]);
      if (!card) return jsonResponse({ error: "Flashcard not found." }, 404);
      if (method === "PATCH") {
        const body = parseJsonBody();
        if (body.front !== undefined) card.front = String(body.front).trim();
        if (body.back !== undefined) card.back = String(body.back).trim();
        if (body.topicId !== undefined) card.topicId = body.topicId ? String(body.topicId) : null;
        if (body.pageNumber !== undefined) card.pageNumber = Math.max(1, Number(body.pageNumber) || 1);
        saveDB(db);
        return jsonResponse({ flashcard: enrichCard(db, card) });
      }
      if (method === "DELETE") {
        db.flashcards = db.flashcards.filter((f) => f.id !== card.id);
        saveDB(db);
        return jsonResponse({ deleted: true, id: card.id });
      }
    }

    // /api/flashcards
    if (path === "/api/flashcards") {
      if (method === "GET") {
        const docId = url.searchParams.get("documentId");
        const topicId = url.searchParams.get("topicId");
        const dueOnly = url.searchParams.get("dueOnly") === "true";
        const list = db.flashcards
          .filter((f) => (!docId || f.documentId === docId) && (!topicId || f.topicId === topicId))
          .filter((f) => !dueOnly || isCardDue(f.nextReviewDate))
          .sort((a, b) => a.nextReviewDate.localeCompare(b.nextReviewDate))
          .map((f) => enrichCard(db, f));
        return jsonResponse({ flashcards: list });
      }
      if (method === "POST") {
        const body = parseJsonBody();
        const docId = String(body.documentId ?? "");
        const doc = db.documents.find((d) => d.id === docId);
        if (!doc) return jsonResponse({ error: "Document not found." }, 404);
        if (body.action === "generate") {
          const pages = db.pages.filter((p) => p.documentId === docId).sort((a, b) => a.pageNumber - b.pageNumber);
          const topics = db.topics.filter((t) => t.documentId === docId);
          const created = createCardsForDoc(docId, doc.title, pages, topics, Number(body.count ?? 6));
          db.flashcards.push(...created);
          saveDB(db);
          return jsonResponse(
            { flashcards: created.map((c) => enrichCard(db, c)), generatedCount: created.length },
            201
          );
        }
        const created: StoredFlashcard = {
          id: uid("fc"),
          documentId: docId,
          topicId: body.topicId ? String(body.topicId) : null,
          front: String(body.front ?? "").trim(),
          back: String(body.back ?? "").trim(),
          pageNumber: Math.min(doc.pageCount, Math.max(1, Number(body.pageNumber ?? 1))),
          repetitions: 0,
          interval: 0,
          easeFactor: 2.5,
          nextReviewDate: new Date().toISOString(),
          lastReviewedAt: null,
          totalReviews: 0,
          correctReviews: 0,
        };
        db.flashcards.push(created);
        saveDB(db);
        return jsonResponse({ flashcard: enrichCard(db, created) }, 201);
      }
    }

    // /api/exams/[id]/submit
    const submitMatch = path.match(/^\/api\/exams\/([^/]+)\/submit$/);
    if (submitMatch && method === "POST") {
      const exam = db.exams.find((e) => e.id === submitMatch[1]);
      if (!exam) return jsonResponse({ error: "Exam not found." }, 404);
      const body = parseJsonBody();
      const answers = (body.answers as Record<string, string>) ?? {};
      const flaggedSet = new Set((body.flaggedIds as string[]) ?? []);
      const qs = db.examQuestions.filter((q) => q.examAttemptId === exam.id).sort((a, b) => a.orderIndex - b.orderIndex);
      let totalScore = 0;
      let correctCount = 0;
      const outcomes: boolean[] = [];
      let runningDiff: Difficulty = exam.currentDifficulty;
      const touchedTopics = new Set<string>();

      for (const q of qs) {
        const ua = (answers[q.id] ?? q.userAnswer ?? "").trim();
        q.userAnswer = ua;
        if (flaggedSet.size) q.isFlagged = flaggedSet.has(q.id);
        if (q.type === "mcq") {
          q.isCorrect = ua.length > 0 && ua.toLowerCase() === q.correctAnswer.trim().toLowerCase();
          q.score = q.isCorrect ? 1 : 0;
          q.aiFeedback = q.isCorrect ? `Correct! ${q.explanation}` : `Incorrect. Correct answer: "${q.correctAnswer}".`;
        } else {
          const g = gradeShort(ua, q.correctAnswer, q.rubric, q.pageNumber);
          q.isCorrect = g.isCorrect;
          q.score = g.score;
          q.aiFeedback = g.feedback;
        }
        outcomes.push(Boolean(q.isCorrect));
        runningDiff = stepDifficulty(runningDiff, outcomes);
        totalScore += q.score ?? 0;
        if (q.isCorrect) correctCount += 1;
        if (q.topicId) touchedTopics.add(q.topicId);
      }
      exam.status = "completed";
      exam.scorePercent = qs.length ? Number(((totalScore / qs.length) * 100).toFixed(1)) : 0;
      exam.correctCount = correctCount;
      exam.currentDifficulty = runningDiff;
      exam.remainingSeconds = Number(body.remainingSeconds ?? exam.remainingSeconds ?? 0);
      exam.completedAt = new Date().toISOString();
      touchedTopics.forEach((tid) => recalcTopic(db, tid));
      saveDB(db);
      return jsonResponse({ exam: formatExamOut(db, exam, true) });
    }

    // /api/exams/[id]
    const examMatch = path.match(/^\/api\/exams\/([^/]+)$/);
    if (examMatch) {
      const exam = db.exams.find((e) => e.id === examMatch[1]);
      if (!exam) return jsonResponse({ error: "Exam not found." }, 404);
      if (method === "GET") return jsonResponse({ exam: formatExamOut(db, exam, true) });
      if (method === "PATCH") {
        const body = parseJsonBody();
        if (body.action === "check_adaptive") {
          const q = db.examQuestions.find((item) => item.id === body.questionId && item.examAttemptId === exam.id);
          if (!q) return jsonResponse({ error: "Question not found." }, 404);
          const ans = String(body.answer ?? "");
          q.userAnswer = ans;
          if (q.type === "mcq") {
            q.isCorrect = ans.trim().toLowerCase() === q.correctAnswer.trim().toLowerCase();
            q.score = q.isCorrect ? 1 : 0;
            q.aiFeedback = q.isCorrect ? `Correct! ${q.explanation}` : `Incorrect. Correct answer: "${q.correctAnswer}". ${q.explanation}`;
          } else {
            const g = gradeShort(ans, q.correctAnswer, q.rubric, q.pageNumber);
            q.isCorrect = g.isCorrect;
            q.score = g.score;
            q.aiFeedback = g.feedback;
          }
          const outcomes = db.examQuestions
            .filter((item) => item.examAttemptId === exam.id && item.isCorrect !== null)
            .sort((a, b) => a.orderIndex - b.orderIndex)
            .map((item) => Boolean(item.isCorrect));
          exam.currentDifficulty = stepDifficulty(exam.currentDifficulty, outcomes);
          saveDB(db);
          return jsonResponse({
            questionId: q.id,
            isCorrect: q.isCorrect,
            score: q.score,
            aiFeedback: q.aiFeedback,
            correctAnswer: q.correctAnswer,
            explanation: q.explanation,
            currentDifficulty: exam.currentDifficulty,
          });
        }
        return jsonResponse({ saved: true });
      }
      if (method === "DELETE") {
        db.exams = db.exams.filter((e) => e.id !== exam.id);
        db.examQuestions = db.examQuestions.filter((q) => q.examAttemptId !== exam.id);
        saveDB(db);
        return jsonResponse({ deleted: true, id: exam.id });
      }
    }

    // /api/exams
    if (path === "/api/exams") {
      if (method === "GET") {
        const list = [...db.exams]
          .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
          .map((e) => formatExamOut(db, e, false));
        return jsonResponse({ exams: list });
      }
      if (method === "POST") {
        const body = parseJsonBody();
        const docIds = (body.documentIds as string[]) ?? [];
        const mode = (body.mode as "timed" | "adaptive") ?? "timed";
        const questionCount = Number(body.questionCount ?? 5);
        const durationMinutes = Number(body.durationMinutes ?? 10);
        const focusTopicId = body.focusTopicId ? String(body.focusTopicId) : null;
        const strictFocus = Boolean(body.strictFocus);

        const topicPool = db.topics.filter((t) => docIds.includes(t.documentId));
        const alloc = allocateQuestionsByTopic(
          topicPool.map((t) => ({
            id: t.id,
            name: t.name,
            masteryScore: mode === "adaptive" || focusTopicId ? t.masteryScore : 50,
          })),
          questionCount,
          focusTopicId,
          strictFocus && Boolean(focusTopicId)
        );

        const examId = uid("exam");
        const createdQs: StoredExamQuestion[] = [];
        let orderIdx = 0;

        for (const a of alloc) {
          const topic = topicPool.find((t) => t.id === a.topicId);
          if (!topic) continue;
          const docPages = db.pages.filter((p) => p.documentId === topic.documentId).sort((x, y) => x.pageNumber - y.pageNumber);
          const relevant = docPages.filter((p) => topic.sourcePages.includes(p.pageNumber));
          const usePages = relevant.length ? relevant : docPages;

          for (let i = 0; i < a.count; i++) {
            const page = usePages[i % usePages.length] ?? docPages[0];
            if (!page) break;
            const sents = extractSentences(page.content);
            const chosen = (sents[i % Math.max(1, sents.length)] ?? page.content).slice(0, 130).trim();
            const isShort = (orderIdx + 1) % 4 === 0;
            const heading = derivePageHeading(page.content, page.pageNumber);
            const diff: Difficulty = topic.masteryScore < 45 ? "easy" : topic.masteryScore < 75 ? "medium" : "hard";

            if (isShort) {
              const kw = Array.from(new Set(tokenize(chosen))).slice(0, 5);
              createdQs.push({
                id: uid("eq"),
                examAttemptId: examId,
                documentId: topic.documentId,
                topicId: topic.id,
                orderIndex: orderIdx++,
                type: "short_answer",
                difficulty: diff === "easy" ? "medium" : diff,
                prompt: `In your own words, explain the key principle of "${topic.name}" covered under "${heading}".`,
                options: null,
                correctAnswer: chosen,
                rubric: `Reference key concepts such as: ${kw.join(", ")}.`,
                explanation: `Reference from the lecture: ${chosen} ${formatCitation(page.pageNumber)}`,
                pageNumber: page.pageNumber,
                userAnswer: null,
                isFlagged: false,
                isCorrect: null,
                aiFeedback: null,
                score: null,
              });
            } else {
              const others = docPages
                .filter((p) => p.pageNumber !== page.pageNumber)
                .flatMap((p) => extractSentences(p.content))
                .map((s) => s.slice(0, 130).trim())
                .filter((s) => s && s !== chosen);
              const fallbacks = [
                "It guarantees zero error on all unseen test data without validation.",
                "It ignores input features and relies purely on random initialization.",
                "It eliminates the need to evaluate model generalization performance.",
              ];
              const distractors: string[] = [];
              for (const d of [...others, ...fallbacks]) {
                if (!distractors.includes(d) && d !== chosen) distractors.push(d);
                if (distractors.length === 3) break;
              }
              const opts = [chosen, ...distractors].sort((x, y) => x.localeCompare(y));
              createdQs.push({
                id: uid("eq"),
                examAttemptId: examId,
                documentId: topic.documentId,
                topicId: topic.id,
                orderIndex: orderIdx++,
                type: "mcq",
                difficulty: diff,
                prompt: `Which of the following statements accurately reflects "${topic.name}" as discussed in the lecture?`,
                options: opts,
                correctAnswer: chosen,
                rubric: null,
                explanation: `Directly supported by the lecture notes: "${chosen}" ${formatCitation(page.pageNumber)}`,
                pageNumber: page.pageNumber,
                userAnswer: null,
                isFlagged: false,
                isCorrect: null,
                aiFeedback: null,
                score: null,
              });
            }
          }
        }

        const focusName = focusTopicId ? db.topics.find((t) => t.id === focusTopicId)?.name : undefined;
        const exam: StoredExamAttempt = {
          id: examId,
          title:
            String(body.title ?? "").trim() ||
            (focusName
              ? `Targeted Drill: ${focusName}`
              : mode === "adaptive"
              ? "Adaptive Practice Session"
              : "Timed Mock Exam"),
          mode,
          documentIds: docIds,
          focusTopicId,
          questionCount: createdQs.length,
          durationSeconds: durationMinutes * 60,
          remainingSeconds: durationMinutes * 60,
          status: "in_progress",
          scorePercent: null,
          correctCount: 0,
          currentDifficulty: "medium",
          startedAt: new Date().toISOString(),
          completedAt: null,
        };
        db.exams.push(exam);
        db.examQuestions.push(...createdQs);
        saveDB(db);
        return jsonResponse({ exam: formatExamOut(db, exam, true) }, 201);
      }
    }

    // /api/analytics
    if (path === "/api/analytics" && method === "GET") {
      const docId = url.searchParams.get("documentId");
      const topics = db.topics
        .filter((t) => !docId || t.documentId === docId)
        .sort((a, b) => a.masteryScore - b.masteryScore);
      const cards = db.flashcards.filter((f) => !docId || f.documentId === docId);
      const completedExams = db.exams
        .filter((e) => e.status === "completed" && e.scorePercent !== null)
        .filter((e) => !docId || e.documentIds.includes(docId))
        .sort((a, b) => (a.completedAt ?? "").localeCompare(b.completedAt ?? ""));

      const dueFlashcards = cards.filter((f) => isCardDue(f.nextReviewDate)).length;
      const avg =
        completedExams.length > 0
          ? Number(
              (
                completedExams.reduce((s, e) => s + (e.scorePercent ?? 0), 0) /
                completedExams.length
              ).toFixed(1)
            )
          : null;

      const activityDates: string[] = [
        ...db.flashcards.map((f) => f.lastReviewedAt).filter((x): x is string => Boolean(x)),
        ...db.exams.map((e) => e.completedAt).filter((x): x is string => Boolean(x)),
      ];

      const radarData = topics.map((t) => {
        const doc = db.documents.find((d) => d.id === t.documentId);
        const tCards = db.flashcards.filter((f) => f.topicId === t.id);
        return {
          topicId: t.id,
          documentId: t.documentId,
          documentTitle: doc?.title ?? "",
          topic: t.name.length > 18 ? `${t.name.slice(0, 16).trim()}…` : t.name,
          fullName: t.name,
          description: t.description,
          mastery: Math.round(t.masteryScore),
          quizAccuracy: null,
          quizAttempts: 0,
          flashcardCount: tCards.length,
          dueCount: tCards.filter((f) => isCardDue(f.nextReviewDate)).length,
          sourcePages: t.sourcePages,
        };
      });

      return jsonResponse({
        kpis: {
          dueFlashcards,
          totalFlashcards: cards.length,
          averageExamScore: avg,
          completedExamsCount: completedExams.length,
          studyStreak: computeStreak(activityDates),
          weakestTopic: radarData[0] ?? null,
        },
        radarData,
        scoreTrend: completedExams.map((e, i) => ({
          index: i + 1,
          id: e.id,
          label: e.completedAt
            ? new Date(e.completedAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })
            : `Exam ${i + 1}`,
          title: e.title,
          score: Math.round(e.scorePercent ?? 0),
          mode: e.mode,
        })),
        provider: {
          configuredProvider: "demo",
          activeProvider: "GitHub Pages Demo",
          demoMode: true,
          model: "browser-grounded-engine",
        },
      });
    }

    // /api/tutor
    if (path === "/api/tutor") {
      if (method === "GET") {
        const docId = url.searchParams.get("documentId") ?? "";
        return jsonResponse({
          messages: db.chats.filter((m) => m.documentId === docId),
          provider: {
            configuredProvider: "demo",
            activeProvider: "demo",
            demoMode: true,
            model: "browser-grounded-engine",
          },
        });
      }
      if (method === "DELETE") {
        const docId = url.searchParams.get("documentId") ?? "";
        db.chats = db.chats.filter((m) => m.documentId !== docId);
        saveDB(db);
        return jsonResponse({ cleared: true });
      }
      if (method === "POST") {
        const body = parseJsonBody();
        const docId = String(body.documentId ?? "");
        const message = String(body.message ?? "").trim();
        const pages = db.pages.filter((p) => p.documentId === docId).sort((a, b) => a.pageNumber - b.pageNumber);
        if (!pages.length) return jsonResponse({ error: "Document not found." }, 404);

        const userMsg: StoredChatMessage = {
          id: uid("msg"),
          documentId: docId,
          role: "user",
          content: message,
          citedPages: [],
          createdAt: new Date().toISOString(),
        };

        const ranked = rankPagesByQuery(pages, message, 4);
        const topScore = ranked[0]?.score ?? 0;
        const topMatches = ranked[0]?.matchedTerms.length ?? 0;
        const notCoveredMsg =
          "This topic is not covered in the uploaded material. Try asking about a concept present in your lecture pages, or upload a document covering that subject.";

        let answer = notCoveredMsg;
        let citedPages: number[] = [];
        let covered = false;

        if (ranked.length > 0 && (topScore >= 0.85 || topMatches >= 1)) {
          const bullets: string[] = [];
          const citedSet = new Set<number>();
          for (const page of ranked.slice(0, 3)) {
            if (page.score < 0.65 && bullets.length > 0) continue;
            const sents = extractSentences(page.content);
            const termSet = page.matchedTerms.map((t) => t.toLowerCase());
            const scored = sents
              .map((s) => ({ s, hits: termSet.filter((t) => s.toLowerCase().includes(t)).length }))
              .filter((x) => x.hits > 0)
              .sort((a, b) => b.hits - a.hits)
              .slice(0, 2);
            if (!scored.length) continue;
            citedSet.add(page.pageNumber);
            for (const item of scored) {
              bullets.push(`- ${item.s} ${formatCitation(page.pageNumber)}`);
            }
          }
          if (bullets.length > 0) {
            citedPages = Array.from(citedSet).sort((a, b) => a - b);
            covered = true;
            answer = `Based on the uploaded lecture material (${citedPages
              .map((p) => formatCitation(p))
              .join(", ")}), here is what the document states:\n\n${bullets.join(
              "\n"
            )}\n\nClick any page citation pill above to inspect the exact source excerpt.`;
          }
        }

        const assistantMsg: StoredChatMessage = {
          id: uid("msg"),
          documentId: docId,
          role: "assistant",
          content: answer,
          citedPages,
          createdAt: new Date(Date.now() + 200).toISOString(),
        };
        db.chats.push(userMsg, assistantMsg);
        saveDB(db);
        return jsonResponse({
          userMessage: userMsg,
          assistantMessage: { ...assistantMsg, covered },
          sources: [],
          provider: "demo",
        });
      }
    }

    return jsonResponse({ error: `Unsupported static endpoint: ${method} ${path}` }, 404);
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : "Request failed." },
      400
    );
  }
}
