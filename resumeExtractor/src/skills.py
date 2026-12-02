"""Static dictionaries used by the rule-based resume parser (no ML / LLM)."""

# Normalised heading text (lowercase, letters and spaces only) -> section key
SECTION_ALIASES = {
    "summary": [
        "summary", "professional summary", "career summary", "profile", "profile summary",
        "career objective", "objective", "about me", "about", "executive summary",
    ],
    "experience": [
        "experience", "work experience", "professional experience", "employment history",
        "work history", "employment",
        "career history", "relevant experience",
    ],
    "internship": [
        "internship", "internships", "internship experience", "internship details", "industrial training",
        "summer internship", "summer training", "apprenticeship", "trainee experience", "vocational training",
    ],
    "education": [
        "education", "educational qualification", "educational qualifications",
        "academic qualification", "academic qualifications", "academics", "academic background",
        "qualification", "qualifications", "education and training", "education details", "educational details",
        "academic details", "educational background", "scholastic record", "academic record", "education summary",
    ],
    "skills": [
        "skills", "technical skills", "key skills", "core competencies", "skill set",
        "technical proficiency", "it skills", "areas of expertise", "programming languages",
        "technical expertise", "skills and tools", "tools and technologies", "skills summary",
    ],
    "projects": [
        "projects", "academic projects", "personal projects", "key projects", "project work",
        "project experience", "major projects", "technical projects", "selected projects",
    ],
    "certifications": [
        "certifications", "certification", "certificates", "certificate", "licenses and certifications",
        "licences and certifications", "courses", "courses and certifications", "training",
        "training and certifications", "professional certifications",
    ],
    "achievements": ["achievements", "awards", "awards and achievements", "accomplishments", "honors", "key achievements",
                     "achievements and awards", "honors and awards", "positions of responsibility", "responsibilities"],
    "languages": ["languages", "language proficiency", "languages known"],
    "interests": ["interests", "hobbies", "hobbies and interests", "interests and hobbies", "personal interests",
                  "interest", "hobby", "extra curricular activities", "co curricular activities"],
    "personal": ["personal details", "personal information", "declaration", "references", "strengths", "key strengths",
                 "contact", "contact details", "contact information", "extracurricular activities", "extra curricular",
                 "volunteering", "publications", "social links", "links", "address"],
}

ROLE_WORDS = [
    "engineer", "developer", "analyst", "manager", "designer", "consultant", "architect",
    "scientist", "administrator", "intern", "trainee", "tester", "qa", "lead", "specialist",
    "executive", "officer", "associate", "programmer", "devops", "sde", "recruiter",
    "accountant", "teacher", "coordinator", "director", "technician", "fresher",
]

NAME_STOP = {
    "resume", "curriculum", "vitae", "cv", "profile", "contact", "objective", "summary",
    "career", "declaration", "page", "details", "personal", "address", "email", "mobile",
    "phone", "skills", "education", "experience", "projects",
    "scanned", "tapsanner", "presentation", "machine", "learning", "notes",
    "interview", "report", "object", "oriented", "programming", "losses",
    "fiber", "optics", "javascript", "angularjs", "document", "certificate",
}

SKILLS = [
    # languages
    "Python", "Java", "JavaScript", "TypeScript", "C++", "C#", "Go", "Golang", "Rust", "Kotlin",
    "Swift", "PHP", "Ruby", "Scala", "Perl", "MATLAB", "Bash", "Shell Scripting", "PowerShell",
    "HTML", "HTML5", "CSS", "CSS3", "SQL", "PL/SQL", "T-SQL", "R Programming", "Dart",
    # web / frameworks
    "React", "React.js", "ReactJS", "Angular", "AngularJS", "Vue.js", "Vue", "Next.js", "Node.js",
    "Express.js", "Express", "Django", "Flask", "FastAPI", "Spring Boot", "Spring", "Hibernate",
    ".NET", "ASP.NET", "Laravel", "Ruby on Rails", "Bootstrap", "Tailwind CSS", "jQuery",
    "Redux", "GraphQL", "REST API", "REST", "Microservices", "Streamlit", "Flutter", "React Native",
    "Android", "Selenium", "Pytest", "JUnit", "Postman", "Swagger",
    # data / ML (classic, not LLM)
    "Pandas", "NumPy", "SciPy", "Scikit-learn", "TensorFlow", "PyTorch", "Keras", "OpenCV", "NLTK",
    "spaCy", "Matplotlib", "Seaborn", "Power BI", "Tableau", "Excel", "Machine Learning",
    "Deep Learning", "Data Analysis", "Data Science", "NLP", "Computer Vision", "ETL",
    "Apache Spark", "PySpark", "Spark", "Hadoop", "Kafka", "Airflow", "Hive", "Databricks",
    "Snowflake", "Data Warehousing", "Statistics",
    # databases
    "MySQL", "PostgreSQL", "SQLite", "MongoDB", "Oracle", "SQL Server", "MS SQL", "Redis",
    "DynamoDB", "Cassandra", "Elasticsearch", "Firebase", "MariaDB", "Neo4j",
    # cloud / devops
    "AWS", "Amazon Web Services", "Azure", "GCP", "Google Cloud", "Lambda", "AWS Lambda", "S3",
    "EC2", "Textract", "API Gateway", "CloudFormation", "SAM", "Terraform", "Ansible", "Docker",
    "Kubernetes", "Jenkins", "CI/CD", "GitHub Actions", "GitLab CI", "Git", "GitHub", "GitLab",
    "Bitbucket", "Linux", "Unix", "Nginx", "Apache", "Prometheus", "Grafana", "Serverless",
    # general / tools
    "Jira", "Agile", "Scrum", "Kanban", "Figma", "Photoshop", "Illustrator", "Canva",
    "Microsoft Office", "MS Office", "Word", "PowerPoint", "Google Sheets", "Salesforce", "SAP",
    "Tally", "WhatsApp API", "Meta Cloud API", "OOP", "Data Structures", "Algorithms",
    "DSA", "TCP/IP", "Networking", "Cyber Security", "Penetration Testing", "Manual Testing",
    "Automation Testing", "SEO", "Digital Marketing", "Content Writing",
    "Talent Acquisition", "Communication", "Leadership", "Problem Solving", "Team Management",
]

CERT_KEYWORDS = r"(?:Certified|Certification|Certificate|Associate|Professional|Specialty|Foundations?)"


# Soft skills are removed from the "technical skills" column
SOFT_SKILLS = {
    "communication", "leadership", "problem solving", "team management", "teamwork", "team work", "time management",
    "adaptability", "creativity", "critical thinking", "collaboration", "interpersonal skills", "public speaking",
    "decision making", "negotiation", "work ethic", "flexibility", "self motivated", "hard working", "punctuality",
    "communication skills", "management skills", "presentation skills", "analytical skills", "productive discussions",
}

# Places used to find the candidate's location in the top (contact) block of the resume
STATES = [
    "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chhattisgarh", "Goa", "Gujarat", "Haryana",
    "Himachal Pradesh", "Jharkhand", "Karnataka", "Kerala", "Madhya Pradesh", "Maharashtra", "Manipur", "Meghalaya",
    "Mizoram", "Nagaland", "Odisha", "Orissa", "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana", "Tripura",
    "Uttar Pradesh", "Uttarakhand", "West Bengal", "Delhi", "New Delhi", "Chandigarh", "Jammu", "Kashmir", "Ladakh",
    "Puducherry", "MH", "MP", "UP", "TN", "KA", "GJ", "RJ",
]
CITIES = [
    "Mumbai", "Pune", "Nagpur", "Nashik", "Aurangabad", "Thane", "Navi Mumbai", "Kolhapur", "Solapur", "Amravati",
    "Delhi", "Noida", "Gurgaon", "Gurugram", "Ghaziabad", "Faridabad", "Bengaluru", "Bangalore", "Mysore", "Mysuru",
    "Mangalore", "Hyderabad", "Secunderabad", "Chennai", "Coimbatore", "Madurai", "Kochi", "Cochin", "Thiruvananthapuram",
    "Trivandrum", "Kolkata", "Howrah", "Ahmedabad", "Surat", "Vadodara", "Rajkot", "Jaipur", "Jodhpur", "Udaipur", "Kota",
    "Lucknow", "Kanpur", "Varanasi", "Agra", "Prayagraj", "Allahabad", "Meerut", "Bhopal", "Indore", "Jabalpur", "Gwalior",
    "Raipur", "Bilaspur", "Patna", "Ranchi", "Jamshedpur", "Bhubaneswar", "Cuttack", "Guwahati", "Dehradun", "Haridwar",
    "Amritsar", "Ludhiana", "Jalandhar", "Visakhapatnam", "Vijayawada", "Tirupati", "Warangal", "Panaji", "Shimla",
    "Srinagar", "Mohali", "Panchkula", "Vapi", "Nanded", "Latur", "Akola", "Wardha", "Chandrapur", "Bhandara", "Gondia",
    "Dubai", "Abu Dhabi", "Singapore", "London", "New York", "San Francisco", "Toronto", "Sydney", "Berlin",
]
COUNTRIES = ["India", "USA", "United States", "UK", "United Kingdom", "UAE", "Canada", "Australia", "Germany", "Singapore"]
