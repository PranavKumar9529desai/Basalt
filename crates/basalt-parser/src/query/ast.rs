/// The type of query output.
#[derive(Debug, Clone, PartialEq)]
pub enum QueryType {
    Calendar(Option<Box<Expr>>),
    Table,
    List,
    Task,
}

/// Error produced while parsing a DQL query string.
#[derive(Debug, thiserror::Error, PartialEq)]
pub enum ParseError {
    /// Trailing text that could not be parsed after a valid query.
    #[error("unexpected trailing text: {0}")]
    Trailing(String),
    /// The query could not be parsed.
    #[error("parse error: {0}")]
    Syntax(String),
}

/// A field reference like `file.name` or `rating`.
///
/// Dotted references stay a single node so projection analysis can treat
/// `file.name`, `frontmatter.x`, and `a.b.c` uniformly. The evaluator walks
/// the segments left to right, indexing into the previous value.
#[derive(Debug, Clone, PartialEq)]
pub struct FieldRef(pub Vec<String>);

/// Sort direction.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SortDirection {
    Asc,
    Desc,
}

/// A field in a SORT clause: `expr [ASC|DESC]`.
#[derive(Debug, Clone, PartialEq)]
pub struct SortField {
    pub expr: Expr,
    pub direction: SortDirection,
}

/// A column in a TABLE/LIST query: `expr AS "alias"`.
#[derive(Debug, Clone, PartialEq)]
pub struct QueryField {
    pub expr: Expr,
    pub alias: Option<String>,
}

/// A data command in a query.
#[derive(Debug, Clone, PartialEq)]
pub enum DataCommand {
    Where(Expr),
    Sort(Vec<SortField>),
    GroupBy { expr: Expr, alias: Option<String> },
    Flatten { expr: Expr, alias: Option<String> },
    Limit(u64),
}

/// A literal value.
#[derive(Debug, Clone, PartialEq)]
pub enum Literal {
    Text(String),
    Number(f64),
    Bool(bool),
    Null,
    List(Vec<Literal>),
    /// ISO-8601 date (`YYYY-MM-DD`) or date-time (`YYYY-MM-DDTHH:mm:ss`).
    Date(String),
    Duration(DurationLit),
    Link(LinkLit),
    /// A tag literal in an expression (`#tag`).
    Tag(String),
}

/// A duration literal such as `4 hr 15 min`. The value type lives in
/// `basalt-types` so the evaluator, wire format, and frontmatter cache share
/// one representation.
pub use basalt_types::DurationValue as DurationLit;

/// A link literal (`[[target]]`, `[[target|display]]`, `[[target#subpath]]`).
#[derive(Debug, Clone, PartialEq)]
pub struct LinkLit {
    pub path: String,
    pub display: Option<String>,
    pub subpath: Option<String>,
    pub embed: bool,
}

/// The kind of a link literal, mirroring DataView's `LinkType`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LinkType {
    File,
    Header,
    Block,
}

impl LinkLit {
    pub fn link_type(&self) -> LinkType {
        match &self.subpath {
            Some(sub) if sub.starts_with('^') => LinkType::Block,
            Some(_) => LinkType::Header,
            None => LinkType::File,
        }
    }
}

/// An expression in a WHERE clause (or a computed field).
#[derive(Debug, Clone, PartialEq)]
pub enum Expr {
    Field(FieldRef),
    Literal(Literal),
    Comparison {
        left: Box<Expr>,
        op: CompareOp,
        right: Box<Expr>,
    },
    Not(Box<Expr>),
    And(Box<Expr>, Box<Expr>),
    Or(Box<Expr>, Box<Expr>),
    /// Arithmetic (`+ - * / %`) on arbitrary values, or the `&`/`|` boolean
    /// operators when they are written symbolically.
    Binary {
        left: Box<Expr>,
        op: BinOp,
        right: Box<Expr>,
    },
    /// Prefix negation (`-expr`). `!`/`not` lower to [`Expr::Not`].
    Negate(Box<Expr>),
    /// A named call (`contains(a, "b")`).
    Func {
        name: String,
        args: Vec<Expr>,
    },
    /// A call through an expression value (`f(x)(y)`, `obj.method(x)`).
    Call {
        target: Box<Expr>,
        args: Vec<Expr>,
    },
    /// Indexing with a computed key (`aliases[0]`, `rows[0].file`).
    Index {
        target: Box<Expr>,
        index: Box<Expr>,
    },
    /// An object literal (`{ a: 1, b: 2 }`); values are full expressions.
    Object {
        entries: Vec<(String, Expr)>,
    },
    /// A list literal (`[a, 1 + 2]`); items are full expressions.
    List {
        items: Vec<Expr>,
    },
    /// A lambda expression (`(x) => x + 1`, `(a, b) => a + b`).
    Lambda {
        params: Vec<String>,
        body: Box<Expr>,
    },
}

/// Arithmetic operators.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BinOp {
    Add,
    Sub,
    Mul,
    Div,
    Rem,
}

/// Comparison operators.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CompareOp {
    Eq,
    Ne,
    Lt,
    Gt,
    Le,
    Ge,
    Contains,
    In,
}

/// FROM source filter.
#[derive(Debug, Clone, PartialEq)]
pub enum SourceFilter {
    Tag(String),
    Folder(String),
    /// Pages linking **to** the target (`[[target]]`).
    Link(String),
    /// Pages the target links **to** (`outgoing([[target]])`).
    Outgoing(String),
    And(Box<SourceFilter>, Box<SourceFilter>),
    Or(Box<SourceFilter>, Box<SourceFilter>),
    Not(Box<SourceFilter>),
}

/// A parsed DQL query plan.
#[derive(Debug, Clone, PartialEq)]
pub struct QueryPlan {
    pub query_type: QueryType,
    pub fields: Vec<QueryField>,
    pub from: Option<SourceFilter>,
    pub commands: Vec<DataCommand>,
    pub without_id: bool,
}

impl Expr {
    /// True when this expression is a single field path with one segment.
    pub fn simple_field(&self) -> Option<&str> {
        match self {
            Expr::Field(FieldRef(parts)) if parts.len() == 1 => Some(parts[0].as_str()),
            _ => None,
        }
    }
}
