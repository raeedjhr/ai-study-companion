import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

const SEED_DOC_TITLE = "Introduction to Machine Learning (CS229 Notes)";

const LECTURE_PAGES: Array<{ pageNumber: number; content: string }> = [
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

async function main() {
  const existing = await prisma.document.findFirst({
    where: { title: SEED_DOC_TITLE },
  });

  if (existing) {
    console.log(`Seed document already exists (id: ${existing.id}). Skipping duplicate seed.`);
    return;
  }

  const totalWords = LECTURE_PAGES.reduce((acc, p) => acc + countWords(p.content), 0);
  const now = new Date();
  const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000);
  const daysFromNow = (d: number) => new Date(now.getTime() + d * 86_400_000);

  const doc = await prisma.document.create({
    data: {
      title: SEED_DOC_TITLE,
      fileName: "cs229-intro-to-ml.pdf",
      sourceType: "pdf",
      pageCount: LECTURE_PAGES.length,
      wordCount: totalWords,
      pages: {
        create: LECTURE_PAGES.map((p) => ({
          pageNumber: p.pageNumber,
          content: p.content,
          wordCount: countWords(p.content),
        })),
      },
    },
  });

  const topicDefs = [
    {
      name: "Linear Regression",
      description: "Hypothesis formulation, MSE cost function, MLE connection, and Normal Equations.",
      masteryScore: 89,
      sourcePages: [1, 2],
    },
    {
      name: "Gradient Descent",
      description: "Learning rate dynamics, batch/SGD/mini-batch variants, and feature scaling.",
      masteryScore: 77,
      sourcePages: [3],
    },
    {
      name: "Bias-Variance Tradeoff",
      description: "Error decomposition, overfitting vs underfitting diagnostics, and learning curves.",
      masteryScore: 38,
      sourcePages: [4],
    },
    {
      name: "Regularization & Cross-Validation",
      description: "L1 Lasso sparsity, L2 Ridge shrinkage, and k-fold validation workflows.",
      masteryScore: 52,
      sourcePages: [5],
    },
    {
      name: "Logistic Regression",
      description: "Sigmoid activation, linear decision boundaries, and binary cross-entropy loss.",
      masteryScore: 68,
      sourcePages: [6],
    },
    {
      name: "Evaluation Metrics",
      description: "Precision, recall, F1 score, ROC-AUC, and class imbalance pitfalls.",
      masteryScore: 83,
      sourcePages: [7],
    },
    {
      name: "Decision Trees & Ensembles",
      description: "Entropy, information gain, Gini impurity, Random Forests, and boosting.",
      masteryScore: 61,
      sourcePages: [8],
    },
  ];

  const topicMap = new Map<string, string>();
  for (const t of topicDefs) {
    const created = await prisma.topic.create({
      data: {
        documentId: doc.id,
        name: t.name,
        description: t.description,
        masteryScore: t.masteryScore,
        sourcePagesJson: JSON.stringify(t.sourcePages),
      },
    });
    topicMap.set(t.name, created.id);
  }

  const cornellCues = [
    {
      question: "How do supervised, unsupervised, and reinforcement learning differ?",
      tag: "Fundamentals",
      pageNumber: 1,
    },
    {
      question: "When should you use Normal Equations vs Gradient Descent?",
      tag: "Optimization",
      pageNumber: 2,
    },
    {
      question: "Why is feature scaling critical for gradient descent?",
      tag: "Preprocessing",
      pageNumber: 3,
    },
    {
      question: "How do you diagnose High Bias vs High Variance on learning curves?",
      tag: "Exam High-Yield",
      pageNumber: 4,
    },
    {
      question: "What is the key geometric difference between L1 Lasso and L2 Ridge?",
      tag: "Regularization",
      pageNumber: 5,
    },
    {
      question: "Why can't MSE be used with sigmoid in Logistic Regression?",
      tag: "Classification",
      pageNumber: 6,
    },
    {
      question: "Why is accuracy misleading on imbalanced classification datasets?",
      tag: "Metrics",
      pageNumber: 7,
    },
    {
      question: "How do Random Forests reduce variance compared to a single Decision Tree?",
      tag: "Ensembles",
      pageNumber: 8,
    },
  ];

  const cornellNotes = [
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
        "Standardize features z = (x - mu)/sigma so elongated elliptical contours become circular for direct descent [p. 3].",
      ],
    },
    {
      heading: "Bias-Variance & Regularization",
      bullets: [
        "Expected test error = Bias^2 + Variance + Irreducible Noise [p. 4].",
        "High Bias (underfitting): train & val errors both high — add features or model capacity [p. 4].",
        "High Variance (overfitting): low train error, high val error — gather more data or regularize [p. 4].",
        "L2 Ridge shrinks weights smoothly and stabilizes inversion; L1 Lasso creates exact zeros for feature selection [p. 5].",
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
        "Random Forests average B trees trained on bootstrap samples with sqrt(n) random features per split to cut variance [p. 8].",
        "Gradient Boosting (e.g., XGBoost) fits sequential trees to residual errors to lower bias [p. 8].",
      ],
    },
  ];

  await prisma.cornellNote.create({
    data: {
      documentId: doc.id,
      cuesJson: JSON.stringify(cornellCues),
      notesJson: JSON.stringify(cornellNotes),
      summary:
        "This lecture covers the core pillars of classical machine learning: framing supervised vs unsupervised tasks [p. 1], fitting linear models via Normal Equations [p. 2] or scaled Gradient Descent [p. 3], diagnosing overfitting via Bias-Variance decomposition [p. 4] and L1/L2 regularization with k-fold cross-validation [p. 5], modeling binary probabilities with convex cross-entropy loss [p. 6], selecting imbalance-safe evaluation metrics [p. 7], and combining high-variance trees into Random Forests or boosted ensembles [p. 8].",
    },
  });

  const flashcardDefs = [
    // 6 DUE cards (due today / overdue) for immediate interactive SM-2 review
    {
      topic: "Bias-Variance Tradeoff",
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
      topic: "Bias-Variance Tradeoff",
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
      topic: "Regularization & Cross-Validation",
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
      topic: "Regularization & Cross-Validation",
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
      topic: "Logistic Regression",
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
      topic: "Decision Trees & Ensembles",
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
    // 6 SCHEDULED (already mastered / reviewed recently for streak & analytics)
    {
      topic: "Linear Regression",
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
      topic: "Linear Regression",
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
      topic: "Gradient Descent",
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
      topic: "Gradient Descent",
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
      topic: "Evaluation Metrics",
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
      topic: "Decision Trees & Ensembles",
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

  for (const fc of flashcardDefs) {
    await prisma.flashcard.create({
      data: {
        documentId: doc.id,
        topicId: topicMap.get(fc.topic) ?? null,
        front: fc.front,
        back: fc.back,
        pageNumber: fc.pageNumber,
        repetitions: fc.repetitions,
        interval: fc.interval,
        easeFactor: fc.easeFactor,
        nextReviewDate: fc.nextReviewDate,
        lastReviewedAt: fc.lastReviewedAt,
        totalReviews: fc.totalReviews,
        correctReviews: fc.correctReviews,
      },
    });
  }

  // Past Exam Attempt 1 (2 days ago, 67% score)
  await prisma.examAttempt.create({
    data: {
      title: "CS229 Midterm Practice #1",
      mode: "timed",
      documentIdsJson: JSON.stringify([doc.id]),
      questionCount: 6,
      durationSeconds: 900,
      remainingSeconds: 215,
      status: "completed",
      scorePercent: 66.7,
      correctCount: 4,
      currentDifficulty: "medium",
      startedAt: daysAgo(2),
      completedAt: new Date(daysAgo(2).getTime() + 685_000),
      questions: {
        create: [
          {
            documentId: doc.id,
            topicId: topicMap.get("Linear Regression") ?? null,
            orderIndex: 0,
            type: "mcq",
            difficulty: "easy",
            prompt: "Which assumption makes minimizing MSE mathematically equivalent to Maximum Likelihood Estimation (MLE)?",
            optionsJson: JSON.stringify([
              "Uniformly distributed target errors",
              "i.i.d. Gaussian target errors N(0, sigma^2)",
              "Exponentially distributed residuals",
              "Zero correlation between input features and targets",
            ]),
            correctAnswer: "i.i.d. Gaussian target errors N(0, sigma^2)",
            explanation: "Assuming independent identically distributed Gaussian noise N(0, sigma^2) yields a log-likelihood whose maximization reduces directly to minimizing MSE [p. 2].",
            pageNumber: 2,
            userAnswer: "i.i.d. Gaussian target errors N(0, sigma^2)",
            isCorrect: true,
            score: 1,
          },
          {
            documentId: doc.id,
            topicId: topicMap.get("Bias-Variance Tradeoff") ?? null,
            orderIndex: 1,
            type: "mcq",
            difficulty: "medium",
            prompt: "If both training error and validation error plateau at a high value, which condition is indicated?",
            optionsJson: JSON.stringify([
              "High variance (overfitting)",
              "High bias (underfitting)",
              "Data leakage into the test set",
              "Optimal model capacity",
            ]),
            correctAnswer: "High bias (underfitting)",
            explanation: "When training and validation error converge closely at a high level, the model lacks capacity and suffers from high bias [p. 4].",
            pageNumber: 4,
            userAnswer: "High variance (overfitting)",
            isCorrect: false,
            score: 0,
          },
          {
            documentId: doc.id,
            topicId: topicMap.get("Regularization & Cross-Validation") ?? null,
            orderIndex: 2,
            type: "mcq",
            difficulty: "medium",
            prompt: "Which regularization method automatically performs feature selection by shrinking irrelevant weights to exact zero?",
            optionsJson: JSON.stringify([
              "L2 Ridge Regression",
              "L1 Lasso Regression",
              "Standardization",
              "Bootstrap aggregation",
            ]),
            correctAnswer: "L1 Lasso Regression",
            explanation: "The L1 penalty has sharp corners on the coordinate axes, driving irrelevant feature coefficients to exact zero [p. 5].",
            pageNumber: 5,
            userAnswer: "L2 Ridge Regression",
            isCorrect: false,
            score: 0,
          },
          {
            documentId: doc.id,
            topicId: topicMap.get("Gradient Descent") ?? null,
            orderIndex: 3,
            type: "mcq",
            difficulty: "easy",
            prompt: "What happens if the learning rate alpha in gradient descent is set too large?",
            optionsJson: JSON.stringify([
              "Convergence slows down safely",
              "Updates can overshoot the minimum and diverge",
              "Features are automatically scaled",
              "The Hessian matrix becomes singular",
            ]),
            correctAnswer: "Updates can overshoot the minimum and diverge",
            explanation: "An overly large step size causes parameter updates to jump past the valley and diverge [p. 3].",
            pageNumber: 3,
            userAnswer: "Updates can overshoot the minimum and diverge",
            isCorrect: true,
            score: 1,
          },
          {
            documentId: doc.id,
            topicId: topicMap.get("Evaluation Metrics") ?? null,
            orderIndex: 4,
            type: "mcq",
            difficulty: "medium",
            prompt: "What is the F1 score?",
            optionsJson: JSON.stringify([
              "Arithmetic mean of accuracy and specificity",
              "Harmonic mean of precision and recall",
              "Ratio of true negatives to false positives",
              "Area under the ROC curve",
            ]),
            correctAnswer: "Harmonic mean of precision and recall",
            explanation: "F1 = 2 * (Precision * Recall) / (Precision + Recall), penalizing extreme imbalance between the two metrics [p. 7].",
            pageNumber: 7,
            userAnswer: "Harmonic mean of precision and recall",
            isCorrect: true,
            score: 1,
          },
          {
            documentId: doc.id,
            topicId: topicMap.get("Logistic Regression") ?? null,
            orderIndex: 5,
            type: "mcq",
            difficulty: "medium",
            prompt: "What is the output range and midpoint of the logistic sigmoid function sigma(z)?",
            optionsJson: JSON.stringify([
              "(-1, 1) with sigma(0) = 0",
              "(0, 1) with sigma(0) = 0.5",
              "[0, +inf) with sigma(0) = 1",
              "(-inf, +inf) with sigma(0) = 0.5",
            ]),
            correctAnswer: "(0, 1) with sigma(0) = 0.5",
            explanation: "The sigmoid function maps real scores to calibrated probabilities in (0, 1) with sigma(0) = 0.5 [p. 6].",
            pageNumber: 6,
            userAnswer: "(0, 1) with sigma(0) = 0.5",
            isCorrect: true,
            score: 1,
          },
        ],
      },
    },
  });

  // Past Exam Attempt 2 (1 day ago, 80% score)
  await prisma.examAttempt.create({
    data: {
      title: "Adaptive Drills — Core ML Concepts",
      mode: "adaptive",
      documentIdsJson: JSON.stringify([doc.id]),
      questionCount: 5,
      durationSeconds: 600,
      remainingSeconds: 192,
      status: "completed",
      scorePercent: 80.0,
      correctCount: 4,
      currentDifficulty: "hard",
      startedAt: daysAgo(1),
      completedAt: new Date(daysAgo(1).getTime() + 408_000),
      questions: {
        create: [
          {
            documentId: doc.id,
            topicId: topicMap.get("Linear Regression") ?? null,
            orderIndex: 0,
            type: "mcq",
            difficulty: "medium",
            prompt: "What is the computational complexity of inverting X^T X in the Normal Equations for n features?",
            optionsJson: JSON.stringify(["O(n)", "O(n log n)", "O(n^2)", "O(n^3)"]),
            correctAnswer: "O(n^3)",
            explanation: "Matrix inversion scales cubically with feature count n, making O(n^3) impractical when n exceeds ~10,000 [p. 2].",
            pageNumber: 2,
            userAnswer: "O(n^3)",
            isCorrect: true,
            score: 1,
          },
          {
            documentId: doc.id,
            topicId: topicMap.get("Evaluation Metrics") ?? null,
            orderIndex: 1,
            type: "mcq",
            difficulty: "medium",
            prompt: "On a dataset with only 1% positive fraud examples, why is a Precision-Recall curve often preferred over ROC?",
            optionsJson: JSON.stringify([
              "PR curves include true negatives explicitly",
              "PR curves focus strictly on the minority positive class",
              "ROC curves cannot be computed for binary classifiers",
              "PR AUC is always equal to accuracy",
            ]),
            correctAnswer: "PR curves focus strictly on the minority positive class",
            explanation: "ROC curves can look overly optimistic when TN is huge, whereas PR curves isolate minority class performance [p. 7].",
            pageNumber: 7,
            userAnswer: "PR curves focus strictly on the minority positive class",
            isCorrect: true,
            score: 1,
          },
          {
            documentId: doc.id,
            topicId: topicMap.get("Bias-Variance Tradeoff") ?? null,
            orderIndex: 2,
            type: "short_answer",
            difficulty: "hard",
            prompt: "Explain why adding more training data rarely fixes a high-bias model.",
            correctAnswer: "A high-bias model underfits because its assumptions are too rigid. Even with infinite data, it cannot represent the underlying nonlinear pattern, so training and validation error remain high.",
            rubric: "Must mention underfitting/rigid model assumptions and note that training and validation errors remain close and high.",
            explanation: "Adding more data reduces variance but does not increase model capacity to fix systematic underfitting [p. 4].",
            pageNumber: 4,
            userAnswer: "Because the model is too simple to fit the data even with more rows.",
            isCorrect: false,
            score: 0.5,
            aiFeedback: "Partial credit (50%): You correctly identified that the model is too simple, but strengthen the answer by referencing high bias, underfitting, and the fact that both training and validation errors remain high [p. 4].",
          },
          {
            documentId: doc.id,
            topicId: topicMap.get("Gradient Descent") ?? null,
            orderIndex: 3,
            type: "mcq",
            difficulty: "medium",
            prompt: "Which gradient descent variant balances fast per-step updates with GPU vectorization efficiency?",
            optionsJson: JSON.stringify([
              "Batch Gradient Descent",
              "Stochastic Gradient Descent",
              "Mini-Batch Gradient Descent",
              "Normal Equations",
            ]),
            correctAnswer: "Mini-Batch Gradient Descent",
            explanation: "Mini-batch gradient descent averages gradients over small batches (e.g., 32–256 rows) to exploit vectorized hardware while keeping updates fast [p. 3].",
            pageNumber: 3,
            userAnswer: "Mini-Batch Gradient Descent",
            isCorrect: true,
            score: 1,
          },
          {
            documentId: doc.id,
            topicId: topicMap.get("Decision Trees & Ensembles") ?? null,
            orderIndex: 4,
            type: "mcq",
            difficulty: "hard",
            prompt: "How do Gradient Boosted Decision Trees (e.g., XGBoost) differ from Random Forests?",
            optionsJson: JSON.stringify([
              "Boosting trains trees independently in parallel",
              "Boosting trains shallow trees sequentially on residual errors to reduce bias",
              "Boosting removes the need for any splitting criterion",
              "Boosting only works for unsupervised clustering",
            ]),
            correctAnswer: "Boosting trains shallow trees sequentially on residual errors to reduce bias",
            explanation: "Random Forests bag independent trees to lower variance, while boosting builds sequential trees correcting prior residuals to lower bias [p. 8].",
            pageNumber: 8,
            userAnswer: "Boosting trains shallow trees sequentially on residual errors to reduce bias",
            isCorrect: true,
            score: 1,
          },
        ],
      },
    },
  });

  // Initial grounded AI Tutor conversation
  await prisma.chatMessage.createMany({
    data: [
      {
        documentId: doc.id,
        role: "user",
        content: "How can I tell if my model is overfitting, and what regularization method should I try?",
        citedPagesJson: "[]",
        createdAt: daysAgo(0),
      },
      {
        documentId: doc.id,
        role: "assistant",
        content:
          "You can diagnose **overfitting (high variance)** using learning curves: training error will be very low while validation error stays significantly higher, leaving a wide generalization gap [p. 4].\n\nTo fix it, consider collecting more training data, reducing feature complexity, or applying regularization [p. 4]. Regularization penalizes large parameter magnitudes to trade a modest increase in bias for lower variance [p. 5]:\n- **L2 Regularization (Ridge)** shrinks weights smoothly toward zero and guarantees (XᵀX + λI) stays invertible under collinear features [p. 5].\n- **L1 Regularization (Lasso)** drives irrelevant feature weights to exact zero, giving you automatic feature selection and sparse models [p. 5].\n\nRemember to tune the hyperparameter λ using **k-fold cross-validation** rather than the held-out test set [p. 5].",
        citedPagesJson: JSON.stringify([4, 5]),
        createdAt: new Date(daysAgo(0).getTime() + 1500),
      },
    ],
  });

  console.log(
    `Seeded "${doc.title}" (${doc.pageCount} pages, ${topicDefs.length} topics, ${flashcardDefs.length} flashcards, 2 exam attempts).`
  );
}

main()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
