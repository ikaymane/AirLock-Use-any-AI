// Common first names across regions, for the no-model person rule. Looked up word by word in a Set
// (a regex alternation of this size would be slow on long pastes). General-knowledge list, not
// derived from any evaluation data.

const EN = `Aaron Abigail Adam Adrian Aiden Alan Albert Alex Alexander Alexandra Alexis Alfred Alice Alicia Alison Allison Alyssa Amanda Amber Amelia Amy Andrea
Andrew Angela Anita Ann Anna Anne Annie Anthony Antonio Arthur Ashley Audrey Austin Barbara Barry Becky Benjamin Bernard Beth Bethany Betty Beverly Billy
Blake Bobby Bonnie Brad Bradley Brandon Brenda Brent Brett Brian Brianna Bridget Brittany Brittney Brooke Bruce Bryan Caitlin Caleb Calvin Cameron Carl
Carla Carlos Carmen Carol Caroline Carolyn Carrie Casey Catherine Cathy Cecilia Chad Charlene Charles Charlotte Chelsea Cheryl Chloe Chris Christian
Christina Christine Christopher Cindy Claire Clara Clarence Claudia Clayton Clifford Clinton Cody Colin Colleen Connor Constance Corey Courtney Craig
Crystal Curtis Cynthia Daisy Dale Damian Dan Dana Daniel Danielle Danny Darlene Darren Darryl Dave David Deborah Debra Denise Dennis Derek Derrick Diana
Diane Dolores Dominic Don Donald Donna Doris Dorothy Douglas Dustin Dwight Dylan Earl Eddie Edgar Edith Edward Edwin Eileen Elaine Eleanor Elena Eli Elijah
Elizabeth Ella Ellen Elliot Emily Emma Eric Erica Erik Erin Ernest Esther Ethan Eugene Eva Evan Evelyn Felicia Fiona Frances Francis Franklin Fred
Frederick Gabriel Gabriella Gail Gary Gavin Gene Geoffrey George Georgina Gerald Geraldine Gilbert Gina Glen Glenn Gloria Gordon Grant Greg Gregory
Gwendolyn Hailey Haley Hannah Harold Harriet Harry Harvey Hayley Heather Heidi Helen Henry Herbert Holly Howard Ian Irene Isaac Isabel Isabella
Isaiah Jack Jackie Jacob Jacqueline Jake James Jamie Jan Jane Janet Janice Jared Jasmine Jason Jeffrey Jenna Jennifer Jenny Jeremy Jerome Jerry Jesse
Jessica Jill Jim Jimmy Joan Joann Joanna Joanne Jodi Joe Joel Johanna John Johnny Jon Jonathan Jordan Joseph Josephine Joshua Joyce Juan Judith Judy
Julia Julian Julie Justin Kaitlyn Karen Karl Kate Katelyn Katherine Kathleen Kathryn Kathy Katie Kayla Keith Kelly Kelsey Ken Kendra Kenneth Kerry Kevin
Kim Kimberly Kirk Kristen Kristin Kristina Kurt Kyle Lacey Lance Larry Laura Lauren Laurie Lawrence Leah Lee Leon Leonard Leslie Lewis Liam Lillian Lily
Linda Lindsay Lindsey Lisa Logan Lois Lori Lorraine Louis Louise Lucas Lucy Luke Lydia Lynn Madeline Madison Malcolm Mandy Marcus Margaret Maria
Marian Marie Marilyn Marion Marjorie Marlene Martha Martin Marvin Mary Mason Matthew Maureen Megan Melanie Melinda Melissa Melvin Meredith Michael
Michele Michelle Miranda Missy Mitchell Molly Monica Morgan Nancy Natalie Nathan Nathaniel Neil Nicholas Nicole Noah Norman Olivia Oscar Owen Pamela
Patricia Patrick Paul Paula Pauline Peggy Penelope Peter Philip Phillip Phyllis Priscilla Rachel Ralph Randall Randy Raymond Rebecca Regina Renee
Rhonda Ricardo Richard Rick Ricky Riley Rita Robert Roberta Robin Rodney Roger Ronald Ronnie Rosemary Ross Roy Russell Ruth Ryan Sabrina Sally Samantha
Samuel Sandra Sara Sarah Scott Sean Seth Shane Shannon Sharon Shawn Sheila Shelby Shelley Sherri Shirley Sidney Simon Sophia Sophie Spencer Stacey Stacy
Stanley Stephanie Stephen Steve Steven Stuart Susan Suzanne Sydney Sylvia Tamara Tammy Tanya Tara Taylor Teresa Terrence Terri Terry Thelma Theodore
Theresa Thomas Tiffany Timothy Tina Todd Tom Tommy Toni Tony Tracey Tracy Travis Trevor Troy Tyler Valerie Vanessa Vernon Veronica Vicki Victor Victoria
Vincent Virginia Walter Wanda Warren Wayne Wendy Wesley Whitney William Willie Wilma Yvonne Zachary Zoe Marcia Wilbur Cecil Clyde Rodger
Roxanne Lorna Myrtle Agnes Mabel Hazel Ethel Gertrude Bertha Norma Delores Lucille Leroy Floyd Herman Willard Elmer Lester Chester Milton Harlan Wade`;

const FR = `Adèle Adrien Agathe Aimé Alain Albane Alexandre Alexis Alice Aline Amandine Amélie Anaïs André Andrée Angèle Annabelle Annick Anouk Antoine
Apolline Armand Arnaud Arthur Aude Audrey Augustin Aurélie Aurélien Axel Baptiste Bastien Benoît Bérénice Bernadette Bertrand Blandine Brigitte Bruno
Capucine Carole Cécile Céline Chantal Charles Clarisse Claude Claudine Clémence Clément Colette Constance Corentin Damien Delphine Denis Didier
Dominique Édouard Éliane Élise Élodie Éloïse Émile Émilie Emmanuel Emmanuelle Éric Estelle Étienne Eugénie Fabien Fabienne Fabrice Félix Florence
Florian Francine François Françoise Frédéric Frédérique Gaëlle Gaëtan Gaspard Geneviève Georges Gérard Germain Ghislaine Gilles Gisèle Grégoire
Guillaume Gustave Guy Hélène Henri Hervé Hippolyte Honoré Hortense Hugues Ingrid Irène Jacques Jacqueline Jeanne Jérémie Jérôme Joëlle Josette
Josiane Jules Julien Juliette Justine Laëtitia Lambert Laurence Léon Léonie Lionel Loïc Louise Lucien Lucienne Ludovic Lydie Madeleine Maëlle
Manon Marcel Marcelle Margaux Marguerite Marianne Marine Marion Martine Mathilde Matthieu Maurice Maxence Maxime Michèle Mireille Monique Murielle
Nadine Noémie Noël Océane Odette Odile Olivier Pascal Pascale Patrice Perrine Philippe Raphaëlle Raymond Régine Régis Rémi Renaud René Roger Romane
Romain Rosalie Sabine Sacha Salomé Sébastien Séverine Simone Solange Solène Stéphane Stéphanie Suzanne Sylvain Sylvie Thibault Thierry Timothée
Tristan Valentin Valentine Véronique Victoire Virginie Xavier Yann Yannick Yves Yvette Zoé`;

const IBERIAN_ITALIAN = `Adolfo Adriana Agustín Alba Alberto Alejandra Alejandro Alfonso Alicia Álvaro Amparo Ana Andrés Ángel Ángela Antonia Araceli Armando Arturo
Beatriz Benito Blanca Camila Carina Carlos Carolina Catalina Cayetana Cristian Cristina Daniela Diego Dolores Eduardo Elena Elisa Emilio Encarnación
Enrique Ernesto Esperanza Esteban Eugenia Eva Federico Felipe Fernanda Fernando Francisca Francisco Gabriela Gerardo Gloria Gonzalo Graciela Guadalupe
Guillermo Gustavo Hernán Hugo Ignacio Inés Inmaculada Irene Isabel Ismael Jaime Javier Jesús Joaquín Jorge José Josefa Juana Julio Leticia Lorena
Lorenzo Lucía Luis Luisa Manuel Manuela Marcela Marcelo Marcos Margarita Mariana Marina Mario Marta Martín Mateo Mercedes Miguel Milagros Mónica
Natalia Nicolás Nuria Óscar Pablo Paloma Patricio Paulina Pedro Pilar Rafael Ramiro Ramón Raquel Raúl Rebeca Ricardo Roberto Rocío Rodrigo Rogelio
Rosa Rosario Rubén Salvador Santiago Sergio Silvia Sofía Soledad Susana Teresa Tomás Valeria Verónica Vicente Víctor Ximena Yolanda
Afonso Antônio Beatriz Bruna Caio Conceição Diogo Fabiana Fábio Flávia Gonçalo Graça João Joaquim Leonor Luana Marcelo Mariana Matheus Paulo Rodrigo
Rui Thiago Tiago Vitória Washington Wellington
Alessandra Alessandro Alessia Alfredo Angelo Anna Antonella Antonio Arianna Aurora Barbara Beatrice Benedetta Bianca Bruno Camilla Carlo Carmela
Caterina Cesare Chiara Claudio Concetta Cristiano Daniele Davide Domenico Donatella Edoardo Elisabetta Emanuele Enrico Enzo Ettore Fabio Fabrizio
Federica Filippo Flavio Francesca Franco Gabriele Gaetano Gianluca Gianni Giacomo Giada Gioia Giorgia Giorgio Giovanna Giovanni Giulia Giulio
Giuseppe Giuseppina Graziella Ilaria Leonardo Letizia Liliana Lorenza Luca Luciano Ludovica Maddalena Manuela Marcello Marco Margherita Mariangela
Marisa Martina Massimo Matteo Mattia Maurizio Michela Michele Nicola Nicoletta Orazio Ornella Paola Pasquale Patrizia Piero Pietro Raffaele Raffaella
Riccardo Rita Roberta Rocco Romeo Rosaria Salvatore Sandro Serena Silvio Simona Simone Stefania Stefano Teresa Tiziana Tommaso Ugo Umberto Valentina
Valerio Vincenzo Vittoria Vittorio`;

const GERMANIC_NORDIC = `Andreas Anja Anke Annegret Annika Arne Astrid Axel Benedikt Bernd Birgit Björn Brigitte Carsten Christa Christoph Claudia Dagmar Detlef Dieter
Dirk Elke Erika Florian Frank Franziska Friedrich Gabriele Gerhard Gisela Gudrun Günter Günther Hannelore Hartmut Heike Heinrich Heinz Helga Helmut
Henrik Herbert Hildegard Holger Horst Ilse Ingeborg Ingo Jan Jens Joachim Johannes Jörg Jürgen Karin Karl Karsten Katharina Katja Kerstin Klaus
Konrad Kristina Lars Lena Lukas Lutz Manfred Margit Marlies Matthias Maximilian Michaela Monika Nadine Niklas Norbert Olaf Ottmar Otto Petra
Rainer Ralf Reinhard Renate Rolf Rüdiger Sabine Sandra Sebastian Siegfried Silke Simone Stefanie Susanne Sven Thorsten Tobias Torsten Udo Ulrich
Ulrike Ursula Uwe Volker Walther Werner Wilhelm Wolfgang Nils Olof Pernilla Ragnar Sigrid Stig Ulf Viggo
Agneta Anders Anneli Bengt Birgitta Britt Elin Emil Erik Fredrik Gunnar Gunilla Håkan Ingrid Johan Karl Kerstin Lennart Linnea Magnus Malin Mats
Mikael Mona Oskar Per Peter Sofie Stina Tove Ulla Åsa Åke Anette Bente Bjørn Eirik Frode Geir Hege Inger Jørgen Kari Kjell Knut Liv Mette Morten
Ole Randi Rune Siri Steinar Svein Terje Tor Trine Trond Vibeke Bram Daan Dirk Femke Floor Fleur Geert Gerrit Henk Hendrik Inge Jaap Jeroen Joost
Joris Kees Koen Lieke Lotte Maarten Marieke Marloes Niels Pieter Ruben Sanne Saskia Sjoerd Thijs Willem Wouter Yvonne Lisanne Mirjam Anouk`;

const ARABIC_TURKISH_PERSIAN = `Abdallah Abdelhak Abdelhakim Abdeljalil Abdelkrim Abdellatif Abdelmajid Abdelouahed Abdelrahman Abdul Abdullah Abir Adel Adnan Afaf Ahlam Aisha
Akram Alaa Ali Amal Amani Amira Ammar Anouar Asma Ayman Aziza Bachir Bahia Basma Bassam Boutaina Chafik Dalia Ehab Fadi Fadoua Fahd Faisal Farah Farid
Faten Fawzi Firas Ghada Ghassan Hadi Hafid Haitham Hala Halima Hamid Hana Hani Hassan Hatem Hayat Heba Hiba Hisham Hussam Iman Imad Ines Issam Jamila
Jihad Kamal Karam Khaled Khalil Lamia Lina Lotfi Lubna Mahmoud Majid Maha Mai Manar Marwa Maryam Mazen Moez Mohsen Mona Mostafa Mouad Mounia Mouna Nada
Nader Nadir Naima Najib Najla Nasser Nawal Nihad Nizar Noor Nour Omar Ouafae Rabab Rabia Rachida Rafik Rami Randa Rania Rashid Reem Rida Riad Rima
Saber Sabrine Safia Said Salah Saleh Salim Salima Salwa Samia Samir Sana Sami Selim Shadi Sherif Siham Soukaina Sufian Tamer Tarek Wael Wafa Walid
Wissal Yasmina Yasser Yousra Zaid Zakia Zineb Ziad Zohra
Ahmet Ali Ayşe Barış Burak Can Cem Deniz Elif Emine Emre Esra Fatma Gökhan Hakan Hande Hasan Hülya İbrahim İlker Kemal Kerem Leyla Mehmet Melek Merve
Murat Mustafa Neslihan Nur Oğuz Onur Orhan Özge Selin Serkan Sevgi Sinan Tuğba Tuncay Ümit Volkan Yasemin Yusuf Zeynep 
Arash Arman Azadeh Babak Bahram Behnaz Dariush Farhad Farnaz Fereshteh Golnar Hamed Kaveh Kian Laleh Mahnaz Mehdi Mina Mitra Nasrin Navid Neda
Omid Parisa Parviz Payam Reza Roya Saeed Sahar Shirin Siavash Soraya Yalda`;

const SOUTH_ASIAN = `Aadhya Aarav Aarti Abhay Abhishek Aditi Aditya Ajay Akash Akshay Amit Amitabh Amrita Anand Ananya Anil Anita Anjali Ankit Anupam Anushka Arjun Arnav
Aruna Arvind Asha Ashok Ashwin Ayesha Bhavna Chandra Darshan Deepa Deepak Deepika Devika Dhruv Dinesh Divya Ganesh Gaurav Geeta Gopal Harish
Harsh Hema Indira Ishaan Ishita Jaya Jyoti Kabir Kailash Kajal Kamala Karan Kartik Kavita Kavya Kiran Krishna Kunal Lakshmi Lalita Madhu Mahesh Manish
Manoj Meena Meera Mohan Mukesh Nandini Naveen Neha Nikhil Nisha Nitin Pankaj Parth Pooja Prakash Pranav Prasad Pratik Preeti Priya Priyanka Rahul Raj
Rajesh Rajiv Rakesh Ramesh Rani Ravi Rekha Reshma Ritu Rohan Rohit Sachin Sahil Sakshi Sameer Sandeep Sanjay Sanjana Santosh Sarita Shalini Shanti
Sharad Shikha Shilpa Shiv Shreya Shruti Siddharth Simran Sneha Sonia Sujata Sunil Sunita Suresh Swati Tanvi Tara Tarun Uma Usha Varun Vijay Vikas
Vikram Vinay Vinod Vishal Vivek Yash Yogesh Imran Farhan Shahid Tariq Zainab
Nadia Rubina Salma Shabnam Asif Bilal Faisal Junaid Kamran Naveed Usman Waqar Zubair`;

const EAST_ASIAN_AFRICAN_SLAVIC_GREEK = `Akira Aiko Daisuke Haruka Hiroko Hiroshi Kaito Kazuki Kenji Keiko Mai Makoto Masato Megumi Minoru Naoki Riku Ryo Sakura Satoshi Shota Takashi
Takumi Yoko Yuki Yuto Yumi Jiwoo Minjun Seojun Jisoo Minji Hyun Jae Sung Wei Fang Jun Lei Ling Ming Xin Yan Ying Zhen Hao Jie Lin Mei Qiang Xiaoming
Thanh Minh Linh Duc Huong Quang Trang Tuan Ngoc Somchai Siriporn
Abebe Adebayo Ade Amara Ayodele Babajide Chidi Chiamaka Chinedu Chioma Efua Emeka Folake Ifeoma Kofi Kwabena Kwame Kwesi Lerato Mandla Musa Ngozi
Nkechi Nnamdi Obinna Oluwaseun Sipho Tendai Thabo Themba Uchenna Yaw Zanele Zodwa
Aleksandar Aleksandra Alexei Anastasia Andrei Anton Bogdan Boris Dmitri Dmitry Ekaterina Elena Galina Igor Irina Ivan Katarzyna Kirill Konstantin
Ludmila Magdalena Maksim Marek Marina Milan Milena Miroslav Natalia Nikolai Oksana Olga Pavel Petra Piotr Radek Sergei Sergey Stanislav Svetlana
Tatiana Tomasz Vadim Valentina Vladimir Wojciech Yelena Yuri Zofia Agnieszka Bartosz Dorota Jakub Krzysztof Łukasz Małgorzata Michał Paweł
Dimitris Eleni Georgios Ioannis Katerina Konstantinos Maria Nikos Panagiotis Sofia Vasilis Yannis Andreea Bogdana Ioana Mihai Radu Stefan`;

/** First names that are also common words or places: only a name when a capitalised surname follows. */
export const AMBIGUOUS_FIRST = new Set(
  `Will May June Grace Hope Faith Joy Rose Mark Bill Art Pat Ray Sunny Summer Autumn Dawn Ruby Jasmine Hunter Chase Lane Max Frank Paris Florence
Georgia Virginia Austin Dallas Houston Jordan Carolina India Sierra Savannah Brooklyn Phoenix Eden Angel Miles Price Major Bishop King Earl Duke
Prince Queen Royal Rich Gay Guy Don Dean Drew Rocky Sandy Holly Ivy Iris Lily Heather Daisy Violet Amber Crystal Jade Pearl Ruby Star Sky Rain River
Stone Wolf Fox Bear Hawk Robin Wren Lark Jay Ford Lincoln Kennedy Madison Jackson Washington Jefferson Taylor Parker Carter Cooper Mason Tyler Morgan
Harper Riley Quinn Reese Rowan Sage Clay Cliff Glen Dale Brook Brooks Wade Chance Victory Justice Constance Patience Prudence Mercy Charity Honor Verity
Rosa Flora Fauna Aurora Gloria Victoria Dolores Mercedes Soledad Pilar Rocío Consuelo Angela Angelica Dominique Claude Noël Marine Rose Pascal Clément
Constant Désiré Fidèle Modeste Prosper Aimé Blanche Ernst Frieda Linde Hilde Kurt Otto Hans Klaus Emil Karl Sven Per Ole Tor Ulf Kim Lee Jan Ali Nur
Can Deniz Umut Mai Ming Jun Lin Hao Jie Yan Ying Ade Musa Milan Lena Nina Luna Maya Mia Ava Ella Emma Eva Ida Ada Zoe Hana Nada Noor Nour Amal Iman
Hala Sana Rana Reem Dina Mona Lina Rita Tina Vera Alba Paz Luz Fe Sol Mar Ines Inés Asha Uma Jaya Tara Rani Raj Dev Hari Ravi Indira
Grant Gene Lance Neil Carol Penny Basil Rosemary Olive Hazel Myrtle Sterling Herb Norman Julia Hugo Siri Sydney Charlotte Regina Eugene Chester Milton
Chelsea Beverly Marion Augusta Alexandria Adelaide Shelby Kent Laurel Cecil Victor Felix Bruno Marco Louis Carmen Teresa Lorenzo Santiago Salvador
Dolores Concepción Trinidad Asunción Natividad Socorro Amparo Esperanza Milagros Rosario Mercedes Consolata Fortunata Benedetta Immacolata`.split(/\s+/),
);

export const FIRST_NAME_SET: ReadonlySet<string> = new Set(
  [EN, FR, IBERIAN_ITALIAN, GERMANIC_NORDIC, ARABIC_TURKISH_PERSIAN, SOUTH_ASIAN, EAST_ASIAN_AFRICAN_SLAVIC_GREEK].flatMap((s) => s.split(/\s+/)).filter(Boolean),
);
